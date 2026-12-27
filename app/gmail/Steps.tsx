"use client";

import { useState } from "react";
import { MANIFEST } from "@/lib/gmailScript";
import { makeHelper } from "../actions";
import { useSave } from "../useSave";

function Copy({ label, text }: { label: string; text: string }) {
  const [state, setState] = useState<"" | "done" | "show">("");
  return (
    <>
      <button type="button" className="ap-copy" onClick={() => navigator.clipboard.writeText(text).then(() => setState("done"), () => setState("show"))}>
        {state === "done" ? "✓ Copied" : label}
      </button>
      {state === "show" && <textarea className="ap-code" readOnly aria-label={label} value={text} rows={6} onFocus={(e) => e.currentTarget.select()} />}
    </>
  );
}

export default function Steps({ again }: { again: boolean }) {
  const { busy, run, problem } = useSave();
  const [script, setScript] = useState("");
  return (
    <div className="su-card">
      <h3>Set it up (about 5 minutes, on a computer)</h3>
      <p className="muted su-p">Open this page on a computer. Copying and pasting is fiddly on a phone.</p>
      {!script ? (
        <>
          {again && <p className="muted su-p">Making a new helper turns the old one off.</p>}
          <button type="button" className="ap-copy" disabled={busy} onClick={() => run(async () => {
            const r = await makeHelper();
            if (r.script) setScript(r.script);
            return r;
          })}>{busy ? "Making it…" : again ? "Make a new helper" : "Make my helper"}</button>
          {problem}
        </>
      ) : (
        <ol className="ap-steps">
          <li>Open <a href="https://script.google.com/home/projects/create" target="_blank" rel="noreferrer">a new Google script</a>. Use the Google account that gets your Airbnb emails.</li>
          <li>Click the code in the big box, select it all and delete it. Then paste this in: <Copy label="Copy part 1" text={script} /></li>
          <li>Click the cog (<b>Project Settings</b>) on the left. Tick <b>Show &ldquo;appsscript.json&rdquo; manifest file in editor</b>.</li>
          <li>Click <b>Editor</b> (&lt; &gt;) on the left, then the file <b>appsscript.json</b>. Delete what&apos;s there and paste this in: <Copy label="Copy part 2" text={MANIFEST} /></li>
          <li>Click the save icon. Then click <b>Code.gs</b>, check the box beside <b>Debug</b> says <b>start</b>, and click <b>Run</b>.</li>
          <li>Google asks for permission. Click <b>Review permissions</b> and pick your account. It warns that Google hasn&apos;t verified the app, because this is your own private script. Click <b>Advanced</b>, then <b>Go to Untitled project</b>, tick every box and continue.</li>
          <li>Wait for <b>All set!</b> at the bottom of the page. Then refresh this page to see it working.</li>
        </ol>
      )}
    </div>
  );
}
