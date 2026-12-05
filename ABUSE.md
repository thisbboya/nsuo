# Abuse and takedowns

## Something on the site shouldn't be there

Open an issue at https://github.com/thisbboya/nsuo/issues with the link to the report (it looks like `/#r/abc123def456`). Don't paste personal details in the issue. Say only what the problem is: "names a person", "my photo", "fake", "shows my house".

We aim to look within 24 hours. While we check, the report comes down.

## What gets removed

- names, phone numbers, faces of people who didn't agree to be shown, house numbers
- accusations against named people or companies
- threats, insults, tribal or political attacks in comments
- spam, ads, made-up reports
- anything that could help someone find the person who reported it

## For moderators

- Review at `/admin.html` (token in `.admin-token`, never share it).
- Before approving, read the text for names and numbers and edit them out. Watch videos to the end for faces and number plates.
- When unsure, reject. The reporter can send it again.
- Hiding a comment: `POST /api/admin/comments/<id>/hide` with the admin token.
