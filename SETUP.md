# Set up your own copy of Readback

The quickest way is to paste [the setup prompt](README.md#set-it-up-with-one-prompt) into Claude Code or Codex. These are the same steps by hand.

You need free accounts with GitHub, Vercel, Telegram and Supadata, plus Claude API credit. Keep every key private. Keys go into Vercel's settings and nowhere else.

## 1. Collect three keys

| Name in Vercel | Where to get it |
| - | - |
| `TELEGRAM_BOT_TOKEN` | In Telegram, open **@BotFather** (the one with the blue tick), send `/newbot` and follow the steps. |
| `SUPADATA_API_KEY` | Free, no card needed. [Sign up for Supadata](https://supadata.ai/?ref=vincent04) (my referral link) and copy the key from the dashboard. |
| `ANTHROPIC_API_KEY` | In the [Claude Console](https://platform.claude.com), add credit under Billing, then create a key under API keys. Turn auto-reload off if you want a hard stop on spending. |

## 2. Put the project on Vercel

1. Fork this repository on GitHub.
2. In Vercel, choose **Add New**, then **Project**, and import your fork.
3. Under **Environment Variables**, add the three keys above. Leave the build settings as they are.
4. Click **Deploy**.

## 3. Add storage for the library

1. In your Vercel project, open **Storage** and create a **Blob** store. Choose **Private** access.
2. Connect it to the project. Vercel adds `BLOB_READ_WRITE_TOKEN` for you.
3. Open **Deployments** and redeploy the latest one, so it picks up the new setting.

## 4. Connect Telegram and lock the bot to you

1. Open `https://YOUR-PROJECT.vercel.app/api/setup` in your browser. It should say "Connected".
2. Send your bot any message. It replies with your Telegram ID, which is a number.
3. Add that number in Vercel as `ALLOWED_TELEGRAM_ID`, then redeploy.
4. Open `/api/setup` once more. This adds the **Library** button to your chat.

The bot processes nothing until `ALLOWED_TELEGRAM_ID` is set. After that it ignores everyone else.

## 5. Try it

Send the bot a YouTube link. You get a short message with the key takeaways and a **Read the full version** button.

If the Library button ever disappears, open `/api/setup` again.

## Optional: Google Docs

The bot can also write each result to a Google Doc.

1. Go to [script.new](https://script.new), signed in to the Google account where you want the documents.
2. Replace what is there with everything from [`google-apps-script/Code.gs`](google-apps-script/Code.gs), and save.
3. Click **Deploy**, then **New deployment**, and choose **Web app**.
4. Set **Execute as** to **Me** and **Who has access** to **Anyone**. Click **Deploy**, then authorize it.
5. Add the web app URL ending in `/exec` in Vercel as `GOOGLE_SCRIPT_URL`, then redeploy.

Anyone who has that link can create documents in your Drive, so treat it like a key.
