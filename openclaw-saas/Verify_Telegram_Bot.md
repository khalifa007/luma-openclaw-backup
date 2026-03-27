# Verifying Telegram Bot

If your bot is not replying, check these common issues:

## 1. Locked User ID
The config sets `dmPolicy: 'allowlist'` and `allowFrom: [YOUR_USER_ID]`.
If you are messaging from a different account, the bot will silently ignore you.

## 2. Webhook Conflict
If you used this token with another bot hosting provider that uses Webhooks, polling might fail.
Fix: Revoke the token in BotFather and generate a new one, or delete the webhook manually.
https://api.telegram.org/bot<YOUR_TOKEN>/deleteWebhook

## 3. Logs
Check the logs of your running instance container.
Look for:
- `Telegram bot started successfully`
- `Polling error`
- `Unauthorized`

## 4. Health Check
Try to hit the health endpoint of your instance (if exposed) to see if it's running.
