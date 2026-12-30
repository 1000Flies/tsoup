# tsoup! for ChatGPT Desktop on Windows

## Install the ZIP

1. [Download the ChatGPT ZIP](https://github.com/1000Flies/tsoup/releases/latest) under **Assets**. Keep it zipped.
2. Open [Plugins in ChatGPT](https://chatgpt.com/plugins) on the web. Choose **Add ZIP file** or **Add → Upload plugin archive**. Select the ZIP and confirm.
3. In ChatGPT Desktop, sign in to the same account and workspace. Install or enable **tsoup!** if prompted.
4. Choose **Codex → This computer**. In a new chat, send **Open tsoup!**

[Get a prepared game](https://github.com/1000Flies/tsoup-games/releases/tag/prepared-games-tsoup%21) and import it in **Library**. You can also start from your own rules.

## Update the ZIP

Finish your turn, save your match and close the table.

1. Download the [latest ChatGPT ZIP](https://github.com/1000Flies/tsoup/releases/latest) and keep it zipped.
2. Open [Plugins on the ChatGPT website](https://chatgpt.com/plugins) with the same account and workspace you use on desktop. Select your existing **tsoup!** plugin.
3. Choose **Upload new version**. If it’s hidden, open **••• → Edit**, then open **•••** again in the editor and select **Upload new version**.
4. Select the new ZIP, review the changes and confirm the update.
5. In ChatGPT Desktop, choose **Quit**, then **reopen the app** to load the update. Closing the window alone may leave the old version running.

If you can’t find **Upload new version**, check your workspace and editing permissions. For a marketplace installation, follow [Marketplace update](#marketplace-update).

Choose **Codex → This computer**. In a new chat, send **Open tsoup!** and check the version in the browser footer.

## Alternative installation via the GitHub marketplace

Use this method only if you prefer a marketplace installation. Keep using the same method for updates.

Open **Codex → This computer** and paste one message below. Allow the requested download and installation. You don't need a GitHub account or a separate Git installation.

### Marketplace install

```text
Install tsoup! for me on this Windows PC. Follow the Install procedure at https://raw.githubusercontent.com/1000Flies/tsoup/main/CHATGPT-INSTALL.md using the official 1000Flies/tsoup repository. Handle the files and commands for me. If Git is missing, use the ZIP method. Confirm the installed version.
```

If prompted during the first install, restart ChatGPT Desktop. In a new chat, send **Open tsoup!**

### Marketplace update

Save and close your table first.

```text
Update tsoup! for me on this Windows PC. Follow the Update procedure at https://raw.githubusercontent.com/1000Flies/tsoup/main/CHATGPT-INSTALL.md using the official 1000Flies/tsoup repository. Keep my library, matches and sign-ins. Handle the files and commands for me. Report the previous and installed versions.
```

In ChatGPT Desktop, choose **Quit**, then **reopen the app** to load the update. Closing the window alone may leave the old version running. In a new **Codex → This computer** chat, send **Open tsoup!** and check the version in the browser footer.

## Instructions for Codex

Use the installed Codex CLI. If it is absent from PATH, locate the desktop app's bundled codex.exe under the user's local OpenAI/Codex/bin directory. Check plugin help. Use the user's normal Codex profile. Never edit plugin caches, alter other plugins or install prerequisites. If the required plugin commands are unavailable, explain what is missing.

Run `codex plugin marketplace list --json` and inspect the source before making changes. Both technical IDs are `tsoup-workbench-lab`. The display name is **tsoup!**. The official Git URL is `https://github.com/1000Flies/tsoup.git` on main. The managed local ZIP source is `%LOCALAPPDATA%\tsoup\chatgpt-marketplace`. If an existing registration points elsewhere, report the conflict and stop. Never delete an existing registration automatically.

### Install procedure

If already registered, use the update procedure. Otherwise, when Git is available, run `codex plugin marketplace add https://github.com/1000Flies/tsoup.git --ref main --json`. Without Git, use the ZIP procedure below. Then complete installation.

### Update procedure

Do not interrupt an active match. Check the installed version using the plugin list or installed manifest. For the official Git source, run `codex plugin marketplace upgrade tsoup-workbench-lab --json` and check for errors. For a managed local source, use the ZIP procedure even if Git has since been installed. If no source exists, use the install procedure. If a previously registered Git source has lost access to Git, explain the issue before changing the registration. Then complete installation.

### ZIP procedure

Download https://codeload.github.com/1000Flies/tsoup/zip/refs/heads/main anonymously to a new temporary location. Use Windows ZIP support. From tsoup-main extract only the .agents/plugins/marketplace.json file and plugins/tsoup-workbench-lab tree, including dotfiles, to a fresh staging directory next to the managed source. Reject entries escaping that directory. Verify the catalog and plugin IDs, version, mcp.json, server/bootstrap.mjs and runtime/node.exe. Compare the runtime SHA-256 with server/runtime-manifest.json. Never include downloads or personal files.

For a new install, put the staged folder at the managed source path above, only if unused. Register it with `codex plugin marketplace add "<absolute managed source path>" --json` using the expanded path. For an update, keep the same registered path. Preserve the previous managed folder as a backup and put the staged folder in its place. Do not register it twice. Restore the backup if installation fails. Clean up only the temporary files and backup created by this operation after success.

### Complete installation

Run `codex plugin add tsoup-workbench-lab@tsoup-workbench-lab --json`. Check command results, installedPath and version against the downloaded manifest. Report an unchanged version as already current. Distinguish installed files from a running plugin. After an update, remind the user to choose **Quit** in ChatGPT Desktop and reopen the app before checking the running version. If tools are available, verify tool discovery and a harmless manual_url call. Otherwise explain how to open a fresh Codex chat and send **Open tsoup!**. Do not start a match.
