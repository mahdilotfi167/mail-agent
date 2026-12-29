//! The people the user writes to and hears from, read from the mail already
//! stored. Address suggestions come from here, so they work offline and never
//! wait for the server.

use rusqlite::params_from_iter;
use rusqlite::types::Value;

use crate::StoreResult;
use crate::store::Store;

/// How many of the newest messages are read. A mailbox older than this still
/// suggests everyone it has written to or heard from recently.
pub const CORRESPONDENT_SCAN_LIMIT: usize = 20_000;

/// Width of the zero-padded timestamp that prefixes a name while the newest
/// non-empty name is picked inside the query.
const STAMP_WIDTH: usize = 20;

/// One address seen in stored mail.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Correspondent {
    /// Lower-case address.
    pub address: String,
    /// The most recent display name used with this address, if any.
    pub name: Option<String>,
    /// How many scanned messages mention the address.
    pub messages: u32,
    /// Time of the newest message that mentions it (UNIX milliseconds).
    pub last_at: i64,
}

impl Store {
    /// Every address in the newest `scan_limit` messages, with how often and
    /// how recently it appears.
    ///
    /// Drafts, deleted rows and the folders in `skip_folders` (Junk, Deleted
    /// Items) are ignored. With `senders_only` only the From address counts;
    /// otherwise To and Cc recipients do too.
    pub fn correspondents(
        &self,
        senders_only: bool,
        skip_folders: &[String],
        scan_limit: usize,
    ) -> StoreResult<Vec<Correspondent>> {
        let mut values: Vec<Value> = Vec::new();
        let skip = if skip_folders.is_empty() {
            String::new()
        } else {
            for folder in skip_folders {
                values.push(Value::Text(folder.clone()));
            }
            format!(
                " AND folder_id NOT IN ({})",
                vec!["?"; skip_folders.len()].join(",")
            )
        };
        values.push(Value::Integer(
            i64::try_from(scan_limit).unwrap_or(i64::MAX),
        ));
        let recipients = if senders_only {
            ""
        } else {
            " UNION ALL \
              SELECT lower(trim(json_extract(j.value, '$.address'))), \
                     COALESCE(json_extract(j.value, '$.name'), ''), r.stamp \
              FROM recent r, json_each(r.to_json) j \
              UNION ALL \
              SELECT lower(trim(json_extract(j.value, '$.address'))), \
                     COALESCE(json_extract(j.value, '$.name'), ''), r.stamp \
              FROM recent r, json_each(r.cc_json) j"
        };
        let sql = format!(
            "WITH recent AS ( \
               SELECT sender_name, sender_address, to_json, cc_json, \
                      COALESCE(received_at, sent_at, 0) AS stamp \
               FROM items \
               WHERE is_deleted = 0 AND is_draft = 0{skip} \
               ORDER BY stamp DESC LIMIT ? \
             ) \
             SELECT address, COUNT(*), MAX(stamp), \
                    MAX(CASE WHEN name <> '' THEN printf('%0{STAMP_WIDTH}d', stamp) || name END) \
             FROM ( \
               SELECT lower(trim(sender_address)) AS address, \
                      COALESCE(sender_name, '') AS name, stamp \
               FROM recent WHERE sender_address IS NOT NULL{recipients} \
             ) \
             WHERE address <> '' \
             GROUP BY address"
        );
        let connection = self.lock()?;
        let mut statement = connection.prepare(&sql)?;
        let rows = statement.query_map(params_from_iter(values), |row| {
            let named: Option<String> = row.get(3)?;
            Ok(Correspondent {
                address: row.get(0)?,
                name: named.map(|text| text.chars().skip(STAMP_WIDTH).collect()),
                messages: row.get(1)?,
                last_at: row.get(2)?,
            })
        })?;
        let mut people = Vec::new();
        for row in rows {
            people.push(row?);
        }
        Ok(people)
    }
}
