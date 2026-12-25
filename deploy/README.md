# Deploying Ping

Ping is live at https://ping.conlin.io as a Cloudflare Worker named `ping` that serves only static files. Pushing to GitHub does not update the live game; deploying is a separate step.

## Update the live game

Run these from this folder with Node 24 or another version `cf` supports; it crashes on Node 23.5. The first time on a computer, install the tool and sign in:

```bash
npm ci
```

```bash
npx cf auth login
```

If your sign-in covers several Cloudflare accounts, set `CLOUDFLARE_ACCOUNT_ID` to the one that holds conlin.io.

See what would be deployed, without changing anything:

```bash
npm run check
```

Then deploy:

```bash
npm run deploy
```

Both copy the game's files into `public`, which is rebuilt every time and not kept in git.

## Take it down

In the Cloudflare dashboard, open the `ping` Worker, remove the custom domain `ping.conlin.io`, then delete the Worker. Nothing else depends on either.
