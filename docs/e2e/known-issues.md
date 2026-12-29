# Known issues from the December 2026 test runs

This replaces the raw reports, which contained real account and server details. The runs used builds from mid-December 2026. Some items may since be fixed, so retest before relying on this list.

| ID | Issue |
|---|---|
| CS-07 | Outgoing attachments are rejected; autosave drops them without a warning |
| CS-24 | Discard closes the composer but leaves the saved draft on the server |
| CS-40 | Undo send does not recall a message |
| CS-47 | Escape in a recipient field opens the discard prompt for the whole message |
| DL-23 | A second message composed within about 12 seconds of a send can be lost (seen twice; cause not confirmed) |
| MA-03, MA-37 | Conversation actions also affect copies in other folders, such as Sent Items |
| MA-05 | "Mark all as read" acts on the open folder, not the clicked one, and stops at 100 conversations |
| MA-06 | Combining the Unread and Has attachments filters shows the wrong list |
| MA-20 to MA-22 | Category names and colors do not match Outlook |
| MA-32 | There is no permanent delete |
| MA-36 | Deleting the open message leaves the reader empty |
| MA-54 | Pinned custom folders do not appear in Favorites, and pins are not saved |
| MC-02 | All-day and recurring markers are missing from received invitations |
| MC-10 to MC-12 | Meeting answers are sent, but the card reports an error |
| MC-22 | Canceled meetings stay in the calendar |
| MC-30 | Events created in the app do not invite attendees |

Meeting fixes are planned in [the meetings and calendar plan](../spec/meetings-calendar-fix-plan.md).
