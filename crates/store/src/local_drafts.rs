//! Replies and forwards the user saved for later. Exchange builds the quoted
//! original only at send time, so until then they live here, encrypted like the
//! rest of the mail.

use rusqlite::params;

use crate::store::Store;
use crate::{StoreResult, now_millis};

impl Store {
    pub fn put_local_draft(&self, reply_to: &str, kind: &str, draft_json: &str) -> StoreResult<()> {
        self.lock()?.execute(
            "INSERT INTO local_drafts (reply_to, kind, draft_json, updated_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (reply_to, kind) DO UPDATE SET
                 draft_json = excluded.draft_json, updated_at = excluded.updated_at",
            params![reply_to, kind, draft_json, now_millis()],
        )?;
        Ok(())
    }

    /// Newest first.
    pub fn list_local_drafts(&self) -> StoreResult<Vec<String>> {
        let connection = self.lock()?;
        let mut statement = connection
            .prepare("SELECT draft_json FROM local_drafts ORDER BY updated_at DESC LIMIT 100")?;
        let rows = statement.query_map([], |row| row.get::<_, String>(0))?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn delete_local_draft(&self, reply_to: &str, kind: &str) -> StoreResult<()> {
        self.lock()?.execute(
            "DELETE FROM local_drafts WHERE reply_to = ?1 AND kind = ?2",
            params![reply_to, kind],
        )?;
        Ok(())
    }
}
