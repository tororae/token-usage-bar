# Token Usage Bar

A Claude Code mod that keeps your AI usage limits in sight. A band above the prompt shows the
5-hour and weekly limits of **Codex**, **Gemini (Antigravity)** and **Claude** as bars, and a
click on the band opens a details pane.

- Bars for each 5-hour and weekly window, with the time left until each resets
- Bars show what is used or what is left: pick it in the details pane
- Shrinks to fit the window; services wrap to a second line when space runs out
- Minimize to small rings with percentages, or close the band for the session
- Details pane: turn each service on or off, reset times, Codex reset passes and their expiry,
  Antigravity's Claude/GPT group, and the linked account (shown only when you click)
- English, Korean and Japanese

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install token-usage-bar --marketplace tororae/token-usage-bar
```

Answer `y` to add the marketplace, then pick a scope (user scope loads it in every session).

From a shell:

```
claude plugin install token-usage-bar --marketplace tororae/token-usage-bar
```

In the Claude desktop app (Code tab), `/plugin` does not run in the prompt box: click **+** next to
the prompt box, then **Plugins**, **Add marketplace** with `tororae/token-usage-bar`, then
**Add plugin** — or run the shell command above. Then start a new session.

## Requirements

Works on **Windows**, **macOS** and **Linux**.

- **Codex**: signed in to the Codex CLI (`~/.codex/auth.json`)
- **Gemini**: signed in to the Antigravity app, whose sign-in is read from the system's secret store
  (Windows Credential Manager, macOS Keychain, Linux Secret Service via `secret-tool`). The `agy`
  CLI, if installed, is used to renew an expired sign-in. macOS may ask once to allow Keychain
  access. *Gemini on macOS and Linux is not yet tested — please open an issue if it shows
  "Not signed in" while you are signed in.*
- **Claude**: nothing extra; Claude Code reports its own limits
- Turn off any service you don't use in the details pane.

## Use

- Click the band to open the details pane, or type `/token-usage-bar` to show the band again,
  refresh and open the pane.
- **Bars show** in the details pane switches every bar, ring and percent between the part of
  each limit used (the default) and the part left.
- `–` minimizes the band to rings, `✕` closes it for this session.
- Values refresh every 2 minutes.

## Privacy

Everything runs on your machine with your own sign-ins. The script calls only the services you
are signed in to (chatgpt.com for Codex, Google's Cloud Code endpoint for Antigravity) to read your
own usage; nothing is sent anywhere else. Your account email is only shown when you click it.

## Note

Codex and Antigravity usage come from undocumented endpoints that their apps use. They may change
without notice and break this mod.

## License

MIT · created by [appcellent](https://appcellent.dev)
