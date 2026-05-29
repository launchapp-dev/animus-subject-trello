# animus-subject-trello

Trello card subject backend for Animus.

## Install

```bash
animus plugin install launchapp-dev/animus-subject-trello --signature-policy strict
```

## Configuration

Required environment:

- `TRELLO_KEY`
- `TRELLO_TOKEN`
- `TRELLO_BOARD_ID`
- `TRELLO_LIST_ID`

Optional environment:

- `TRELLO_BASE_URL` defaults to `https://api.trello.com/1`
- `TRELLO_READY_LIST_ID`
- `TRELLO_IN_PROGRESS_LIST_ID`
- `TRELLO_BLOCKED_LIST_ID`
- `TRELLO_DONE_LIST_ID`
- `TRELLO_CANCELLED_LIST_ID`

## Subject Kind

This plugin serves `trello.card` subjects. Subject ids are shaped as:

```text
trello.card:5abbe4b7ddc1b351ef961414
```

Trello cards are list-based. Configure list-id environment variables to map
lists to Animus statuses. Without a terminal-status list mapping, setting
`done` or `cancelled` archives/closes the card.
