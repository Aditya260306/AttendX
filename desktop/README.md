# BSIPL Attendance for Windows

## Install

Run the x64 installer from `desktop/release`. It installs into Program Files and includes the desktop interface, API, office sync agent and their runtime dependencies.

On first launch, open the configuration folder from the setup dialog. Fill in `runtime.env` using [the template](runtime.env.example), save, and choose **Retry**. You can also import a prepared file from the setup dialog.

| PC | Configuration |
| --- | --- |
| Office administrator running the bundled API | Supabase HTTPS URL, publishable or anon key, server key and admin email allow-list |
| Client PC using an existing API | Supabase HTTPS URL, publishable or anon key, and the remote HTTPS API address |
| Office PC collecting punches | The office configuration plus the machine names, addresses, ports and IDs |

Use the same Supabase project for the API, sign-in and office agent. The bundled API listens on a local loopback port assigned at startup. Supabase and the configured attendance devices must be reachable for their respective workflows.

## Start office sync

On the designated office PC, right-click the tray icon and choose **Enable or update office sync at startup**. Approve the Windows administrator prompt. The installed Windows startup task runs the bundled agent in the background, including when the desktop app is closed or nobody is signed in.

If you have an existing **AttendX Agent** Windows service, stop and disable it before enabling the new task. Check the **Devices** page for recent sync activity and Task Scheduler for **BSIPL Attendance Office Sync**. Closing the app window hides it in the tray. **Quit desktop app** exits the UI and bundled API. The office sync task runs independently.

After editing machine settings in `runtime.env`, choose **Enable or update office sync at startup** again to update the service copy. Choose **Disable office sync task** before uninstalling or upgrading, then enable it again after upgrading. Task log files are in `%ProgramData%\BSIPL Attendance Office Sync\logs` and require administrator access. The bundled API log is in the app configuration folder.

Apply any pending database migrations in order before deploying the upgraded API and agent. Device-specific late cutoffs need migration `009_device_late_cutoff.sql`.

## Build

From the repository root in PowerShell:

```powershell
npm --prefix web ci
npm --prefix desktop ci
npm --prefix desktop run dist
```

The build stages the API and agent from their lockfiles and applies the agent’s device library patch. Supply a Windows code-signing certificate in the build environment to sign an installer for wider distribution.

Run `npm --prefix desktop run smoke:win` after building to check packaged startup, the logo, the loopback API and authentication with fixture configuration.
