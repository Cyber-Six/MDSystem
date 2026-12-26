# Portal, proxy and mobile failures

## Check from the inside out

On the deployment host, use the actual published addresses and ports. For the standard local setup, the following examples use curl in a POSIX shell. On Windows use curl.exe if curl resolves to another command.

- `curl -I http://localhost:3000/` checks the patient web entry.
- `curl -I http://staff.localhost:3001/` checks the staff entry using its expected local hostname.
- `curl -sS http://localhost:3000/info/maintenance` reads the patient maintenance window. An until value of null indicates no active window. A future value is the planned end.

If a port is unavailable, compare the host mapping with `docker compose ps`. Check whether the intended process is running and listening. If local responses are healthy but the public site fails, check the public hostname, certificate, proxy upstream and forwarded host and protocol.

## Interpret common symptoms

- Patient 503 with PATIENT_MAINTENANCE. Confirm the approved window with the administrator. Overlapping windows can extend the pause. The database controls access even if the scheduler is stopped. Restarting it will not end the window.
- Proxy 502 or 504. Compare upstream reachability, API latency and dependency failures. Check whether a timed-out write committed before retrying.
- Blank page after release. Check missing script or stylesheet requests, cached HTML, the served build and the API destination. Compare a clean browser session before changing server settings.
- Mobile fails while web works. Check the installed app revision and EXPO_PUBLIC_API_URL. A physical device's localhost points to the device. Verify certificate trust and reachability from its network.

After correction, repeat the affected path from the user's network. Test both an allowed page and an authenticated operation. See [maintenance behavior](../../Backend/services/scheduler/maintenance.js) and [mobile setup](../../mds-mobile/README.md).

## Screen guide · Test the default local entries

![Deployment host with default port mappings](../assets/screenshots/maintainer/annotated/portal-checks.png)

1 Check the patient response. 2 Check staff with its local hostname. 3 Inspect the patient maintenance window. Compare public routes and permitted reads before declaring recovery.
