# Gridiron 100 Clean Project

Fresh Cloudflare Pages + D1 project.

## Important
There is deliberately NO wrangler.jsonc file.

## Cloudflare configuration
Create a new Pages project from a new GitHub repository containing these files.

Build command: None
Build output directory: /
Root directory: /

Create/add these Production settings:
- D1 binding name: DB
- D1 database: your new or existing D1 database
- Secret: ADMIN_EMAIL
- Secret: ADMIN_PASSWORD

This version does NOT use ADMIN_SECRET.

## Test
After deployment visit:
https://YOUR-PROJECT.pages.dev/api/state

You should receive JSON containing board, queue, and squares.
