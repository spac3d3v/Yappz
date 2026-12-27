# Yappz

Static site (HTML/CSS/JS) backed by Supabase project `tkqerrwejkluhhvgeixy` (London).

## Run it
    cd yappz
    python3 -m http.server 3000
Then open http://localhost:3000/landing.html

## Sign-up
The `signup` Edge Function creates accounts that work immediately and sends no email, so the
built-in mail limit doesn't apply. Email addresses are therefore **not verified**.
Sign-up is limited to 10 per IP address and 200 in total each hour.
Changing an email address still sends a message and needs your own SMTP provider to be reliable.

## What's in Supabase
- `supabase/migrations/001_init.sql` - tables, row level security, functions, avatar bucket (already applied)
- `supabase/functions/username-login` - log in with a username (already deployed)
- `js/config.js` - project URL and publishable key

## Not built yet
Shop, message scanning, account deletion, pictures in groups and servers.

## Groups, servers and stories
Group chats hold up to 10 friends and are end-to-end encrypted once every member has set up encryption. Servers hold up to 100 people, have channels, are joined with an invite code and are not end-to-end encrypted. Stories last 24 hours, are visible to friends and are not end-to-end encrypted.

These features and group calls rely on `supabase/migrations/012_spaces_stories_group_calls.sql` (already applied).

Server settings (picture, colour, description), voice rooms, the pinned board, announcement rooms and removing members need `supabase/migrations/013_server_settings.sql`, which is not applied yet. The site hides them until it is.

## Moderation (run in the Supabase SQL editor)
    select * from reports order by id desc;
    select warn_user('username', 'reason');   -- lowers their trust level
    select ban_user('username', 7);           -- days
    select clear_warnings('username');
Set `contact` in `js/config.js` so people can ask about their data.

## Ranks and calls
`space` is the Owner; staff tools are under Settings, Admin. Calls work between friends and inside group chats (up to 6 people, sent directly between browsers) and use a public STUN server only, so some networks (strict school or mobile networks) will fail without a TURN relay.

## Appearance
Season themes (Auto, Space, Winter, Spring, Summer, Autumn) are under Settings, Appearance (`js/looks.js`, `css/looks.css`). The choice is bit-packed into a short code and kept in the browser.

## Cosmetics
Frames, name badges and banners are images in `assets/cosmetics/`, listed in `cosmetics.json`. To add one, upload the image to GitHub and add a line to that file. `tools/make_art.py` redraws the built-in art; `tools/split_atlas.py atlas.svg` rebuilds the frames from a decoration atlas.
Atlas frames use a 240x240 canvas with the avatar filling the middle 164.

## Quests and community cosmetics
Progress and badges are worked out in the database (`quests()`). Only the owner and admins can add cosmetics; remove them under Admin, Cosmetics. Those files live in the Supabase `cosmetics` bucket.

## Encryption and password reset
Direct messages use ECDH P-256 and AES-GCM in the browser (`js/crypto.js`). The server stores public keys and a copy of each
private key locked with the user's recovery code. Password reset (`supabase/functions/reset-password`) needs that code; no email.
Not covered: uploaded pictures, reactions, metadata, call setup. Messages sent before setup stay readable.

## Beta
Admin, Beta: invite codes (off by default), feedback, and a backup download (owner with 2FA). Never commit a backup.

## Calls on strict networks
Add a TURN server as `iceServers` in `js/config.js` if calls fail to connect.
