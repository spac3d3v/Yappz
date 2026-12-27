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
Servers, group chats, group calls, stories, Shop, message scanning, account deletion.

## Moderation (run in the Supabase SQL editor)
    select * from reports order by id desc;
    select warn_user('username', 'reason');   -- lowers their trust level
    select ban_user('username', 7);           -- days
    select clear_warnings('username');
Set `contact` in `js/config.js` so people can ask about their data.

## Ranks and calls
`space` is the Owner; staff tools are under Settings, Admin. Calls are one-to-one and use a public STUN server only, so some networks (strict school or mobile networks) will fail without a TURN relay.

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

## Pending database change
`supabase/migrations/011_privacy_wallet_roles.sql` has not been applied yet. Until it is:
- YapyGams and Gems stay hidden
- staff badges show only to friends
- the database still sends emails to admins (the site no longer shows them)
- the old report limit applies and owner backups still include unencrypted messages

## Calls on strict networks
Add a TURN server as `iceServers` in `js/config.js` if calls fail to connect.
