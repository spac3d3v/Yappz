# Yappz

Static site (HTML/CSS/JS) backed by Supabase project `tkqerrwejkluhhvgeixy` (London).

## Run it
    cd yappz
    python3 -m http.server 3000
Then open http://localhost:3000/landing.html

## One dashboard setting before friends can sign up
Supabase turns on email confirmation by default, and its built-in mail service only
delivers to your own organisation's members, a couple of emails per hour.
Either:
- Authentication -> Sign In / Providers -> Email -> turn off "Confirm email", or
- add your own SMTP provider under Authentication -> Emails.

When you host the site, set Authentication -> URL Configuration -> Site URL to
`https://your-domain/landing.html` and add it to the redirect list.

## What's in Supabase
- `supabase/migrations/001_init.sql` - tables, row level security, functions, avatar bucket (already applied)
- `supabase/functions/username-login` - log in with a username (already deployed)
- `js/config.js` - project URL and publishable key

## Not built yet
Servers, Shop, Quests, voice/video calls (mute/deafen and device choice are not connected
to calls), message scanning, account deletion, password reset.
