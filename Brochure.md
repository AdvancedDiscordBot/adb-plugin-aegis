# Aegis

Automated threat detection: anti-raid, anti-spam, anti-link, and anti-alt. Each module independently toggleable.

## Features

- **Anti-Raid** — Detects rapid join surges and triggers a server lockdown automatically
- **Anti-Spam** — Flags and actions members sending too many messages in a short window
- **Anti-Link** — Blocks unauthorized URL sharing (configurable whitelist coming soon)
- **Anti-Alt** — Flags or kicks accounts below a minimum age threshold

All modules are independent — enable only what your server needs.

## Configuration

| Setting | Description | Default |
|---------|-------------|---------|
| `log_channel_id` | Channel for Aegis alerts | — |
| `raid_joins` | Join count that triggers raid mode | 10 |
| `raid_seconds` | Detection window in seconds | 10 |
| `spam_messages` | Messages before spam action fires | 5 |
| `spam_seconds` | Spam detection window in seconds | 3 |
| `spam_action` | Action on spam: `warn`, `mute`, `kick`, or `ban` | `mute` |
| `alt_min_age_days` | Minimum account age in days | 7 |
| `alt_action` | Action on alt detection: `flag` or `kick` | `flag` |

## Notes

Aegis runs entirely in the background — no commands needed. Configure the settings and Aegis monitors automatically from the moment the bot starts.
