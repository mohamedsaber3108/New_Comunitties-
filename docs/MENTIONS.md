# @mentions (item 20)

Writing `@username` in a post or comment sends that member a `mention`
notification that links to the post (`/posts/<id>`).

## Rules (server/mentions.js)

- Plain text only. Nothing is stored as HTML. The client styles `@name` with a
  React span (src/MentionSuggest.jsx, `MentionText`); no `dangerouslySetInnerHTML`.
- Pattern: `@` followed by Unicode letters/digits/marks, with inner `_ . -`.
  Arabic and Latin both work. The `@` must not follow a letter, digit,
  `_ . @ / + -`, so `a@b.com` and URLs are not mentions. Trailing `. - _` is dropped.
- Matching is case-insensitive on `User.username`. Only active, non-deleted accounts resolve.
- At most 5 distinct handles per post or comment; the rest are ignored.
- No notification for: the writer, anyone blocked by or blocking the writer or
  the post author (they cannot open the post), a post that is not published
  (held for new-member review or hidden), or a member who is not in the
  directory (`discoverable=false`) and not in the post's community.
- Delivery goes through `notify()`, so each member's notification preferences
  (in-app off, kind allow-list, email/digest) apply.
- On a comment, the post author is not alerted twice: they already get the "comment" alert.
- A post held for review sends no mention alerts when a moderator later publishes it. Editing a post does not parse mentions.
- Failures are logged (`mentions.failed`) and never fail the post or comment.

## Composer autocomplete

After `@` plus one character, the post box and comment box query
`GET /api/v1/members?q=&limit=5` (250 ms debounce). The directory only lists
members who opted in, so others can still be mentioned by typing the full handle.
Keys: Up/Down, Enter or Tab to pick, Esc to close. The list is a `listbox`
linked to the field with `aria-activedescendant`, and follows the text direction.

Handles are generated at signup (`u` + 12 hex characters) unless an admin changes them.

No migration and no env switch.
