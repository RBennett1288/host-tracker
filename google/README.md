# Connect Gmail

One Google Apps Script, published once by whoever runs Host Tracker. `Code.gs` and `appsscript.json` are made from `lib/gmailScript.ts` (a test checks they match).

1. On a computer, open https://script.google.com/home/projects/create and name the project **Host Tracker**.
2. Replace everything in **Code.gs** with this folder's `Code.gs`.
3. Project Settings (the cog): tick **Show "appsscript.json" manifest file in editor**. Back in the editor, replace everything in **appsscript.json** with this folder's copy. Save.
4. **Deploy**, **New deployment**, type **Web app**. Execute as **User accessing the web app**, access **Anyone with a Google account**. Deploy.
5. Put the web app address (it ends in `/exec`) in Vercel as `GMAIL_CONNECT_URL` and redeploy.

To change the script later: paste the new code, then **Deploy**, **Manage deployments**, edit, **New version**. That keeps the same address.

Google shows hosts an "unverified app" warning and allows 100 people in total. Beyond that it needs Google's verification and a security assessment, because the script can read Gmail.
