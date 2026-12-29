use rusqlite::{OptionalExtension, Row, params};

use crate::{Store, StoreResult, now_millis};

/// A note: plain text under a key.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NoteRecord {
    pub key: String,
    pub content: String,
    /// What the note is attached to, for lists. Empty for keyed notes.
    pub label: String,
    /// From the index; only notes the user or the assistant added have one.
    pub description: Option<String>,
    pub updated_at: i64,
}

const SELECT: &str = "SELECT n.key, n.content, n.label, i.description, n.updated_at \
     FROM notes n LEFT JOIN note_index i ON i.key = n.key";

fn record(row: &Row<'_>) -> rusqlite::Result<NoteRecord> {
    Ok(NoteRecord {
        key: row.get(0)?,
        content: row.get(1)?,
        label: row.get(2)?,
        description: row.get(3)?,
        updated_at: row.get(4)?,
    })
}

impl Store {
    pub fn list_notes(&self) -> StoreResult<Vec<NoteRecord>> {
        let connection = self.lock()?;
        let mut statement = connection.prepare(&format!("{SELECT} ORDER BY n.key"))?;
        let rows = statement.query_map([], record)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn get_note(&self, key: &str) -> StoreResult<Option<NoteRecord>> {
        let connection = self.lock()?;
        Ok(connection
            .query_row(&format!("{SELECT} WHERE n.key = ?1"), [key], record)
            .optional()?)
    }

    /// Write a note. An empty `label` or a missing `description` keeps what is
    /// there.
    pub fn save_note(
        &self,
        key: &str,
        content: &str,
        label: &str,
        description: Option<&str>,
    ) -> StoreResult<()> {
        let mut connection = self.lock()?;
        let transaction = connection.transaction()?;
        transaction.execute(
            "INSERT INTO notes (key, content, label, updated_at) VALUES (?1, ?2, ?3, ?4) \
             ON CONFLICT(key) DO UPDATE SET content = excluded.content, \
             label = CASE WHEN excluded.label = '' THEN notes.label ELSE excluded.label END, \
             updated_at = excluded.updated_at",
            params![key, content, label, now_millis()],
        )?;
        if let Some(description) = description {
            transaction.execute(
                "INSERT INTO note_index (key, description) VALUES (?1, ?2) \
                 ON CONFLICT(key) DO UPDATE SET description = excluded.description",
                params![key, description],
            )?;
        }
        transaction.commit()?;
        Ok(())
    }

    pub fn delete_note(&self, key: &str) -> StoreResult<bool> {
        let mut connection = self.lock()?;
        let transaction = connection.transaction()?;
        transaction.execute("DELETE FROM note_index WHERE key = ?1", [key])?;
        let deleted = transaction.execute("DELETE FROM notes WHERE key = ?1", [key])? > 0;
        transaction.commit()?;
        Ok(deleted)
    }

    /// Keep a draft lesson; `data` is the caller's JSON.
    pub fn put_draft_lesson(&self, draft_id: &str, state: &str, data: &str) -> StoreResult<()> {
        let connection = self.lock()?;
        connection.execute(
            "INSERT INTO draft_lessons (draft_id, state, data, updated_at) VALUES (?1, ?2, ?3, ?4) \
             ON CONFLICT(draft_id) DO UPDATE SET state = excluded.state, data = excluded.data, \
             updated_at = excluded.updated_at",
            params![draft_id, state, data, now_millis()],
        )?;
        Ok(())
    }

    pub fn get_draft_lesson(&self, draft_id: &str) -> StoreResult<Option<(String, String)>> {
        let connection = self.lock()?;
        Ok(connection
            .query_row(
                "SELECT state, data FROM draft_lessons WHERE draft_id = ?1",
                [draft_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?)
    }

    /// `(draft id, data)` of the lessons in `state`, oldest first.
    pub fn list_draft_lessons(&self, state: &str) -> StoreResult<Vec<(String, String)>> {
        let connection = self.lock()?;
        let mut statement = connection.prepare(
            "SELECT draft_id, data FROM draft_lessons WHERE state = ?1 ORDER BY updated_at",
        )?;
        let rows = statement.query_map([state], |row| Ok((row.get(0)?, row.get(1)?)))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn delete_draft_lesson(&self, draft_id: &str) -> StoreResult<()> {
        let connection = self.lock()?;
        connection.execute("DELETE FROM draft_lessons WHERE draft_id = ?1", [draft_id])?;
        Ok(())
    }

    /// Forget drafts that were never sent.
    pub fn prune_draft_lessons(&self, before_millis: i64) -> StoreResult<()> {
        let connection = self.lock()?;
        connection.execute(
            "DELETE FROM draft_lessons WHERE state <> 'ready' AND updated_at < ?1",
            [before_millis],
        )?;
        Ok(())
    }

    pub fn decline_note_text(&self, key: &str, text: &str) -> StoreResult<()> {
        let connection = self.lock()?;
        connection.execute(
            "INSERT OR REPLACE INTO declined_notes (key, text, at) VALUES (?1, ?2, ?3)",
            params![key, text, now_millis()],
        )?;
        Ok(())
    }

    /// The most recently declined suggestions, newest first.
    pub fn declined_note_texts(&self, limit: u32) -> StoreResult<Vec<(String, String)>> {
        let connection = self.lock()?;
        let mut statement =
            connection.prepare("SELECT key, text FROM declined_notes ORDER BY at DESC LIMIT ?1")?;
        let rows = statement.query_map([limit], |row| Ok((row.get(0)?, row.get(1)?)))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }
}
