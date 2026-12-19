# texecom-dashboard

**A modern web app for your Texecom Premier Elite alarm: see it, set it, and change its settings
from a browser instead of the keypad or Wintex.**

It runs alongside [texecom-service](https://github.com/danielroy96/texecom-service), which owns the
connection to the panel, and you sign in with your Home Assistant account.

![The overview: areas, the panel's keypad, power and live events](docs/images/overview.png)

- **Live overview:** each area's state, arming and disarming, the zones in use and what they see now, the
  panel's own keypad (screen, lights and sounds), alerts, and live events.
- **Every setting, in plain words:** zones, areas, users, keypads, outputs, timers and more, with
  help for each option and the installation manual's name and number so you can find it on the
  keypad too.
- **Safe changes:** edits are staged, reviewed side by side and sent together. Every change is
  journalled with who made it, and can be undone.
- **Tools the keypad hides:** a walk test, the panel's own bell and speaker tests, diagnostics for
  wireless devices and keypads, the full event log (searchable, exportable), and settings history
  with snapshots.

| Edit a zone | Settings by topic | Find any setting (⌘K) |
|---|---|---|
| ![Editing a zone](docs/images/zone-editor.png) | ![The bells and sounders page](docs/images/topic-bells.png) | ![Searching for a setting](docs/images/search.png) |

## Run it

You need [texecom-service](https://github.com/danielroy96/texecom-service) running with its
gateway on (`GATEWAY_TOKEN` set), and Home Assistant for signing in.

```yaml
services:
  texecom-dashboard:
    image: ghcr.io/danielroy96/texecom-dashboard:main
    restart: unless-stopped
    ports: ['8080:8080']
    environment:
      NUXT_GATEWAY_URL: http://texecom:8710 # texecom-service's gateway
      NUXT_GATEWAY_TOKEN: ${GATEWAY_TOKEN} # the same token the service has
      NUXT_PUBLIC_HA_URL: https://ha.example.com # Home Assistant, as your browser reaches it
      NUXT_HA_INTERNAL_URL: http://homeassistant.local:8123 # ...and as this server reaches it
```

When upgrading, update texecom-service first. Passive walk checks and **Add a user** rely on
the service reporting eligible zone types and available user slots. Both features stay unavailable
if the service cannot supply those details.

Then, in Home Assistant, add the dashboard's address to the allowed origins (Settings → System →
Network), put a TLS proxy in front of port 8080, and sign in with a Home Assistant admin account.
Keep it on your LAN or behind a VPN, not on the open internet.

More: [configuration and deployment](docs/configuration.md), [signing in and security](docs/security.md).

## Documentation

- [What it does](docs/features.md): every page and feature
- [How changes work](docs/changes.md): staging, review, the journal and undo
- [Signing in and security](docs/security.md)
- [Configuration and deployment](docs/configuration.md)
- [Development](docs/development.md)

## Contributing

Issues and pull requests are welcome. You don't need an alarm: texecom-service has a simulated
panel to develop against ([docs/development.md](docs/development.md)).

```bash
mise install && npm install
npm run lint && npm run typecheck && npm test
```

See [CONTRIBUTING.md](CONTRIBUTING.md). Security reports go to texecom-service's
[SECURITY.md](https://github.com/danielroy96/texecom-service/blob/main/SECURITY.md).

> This is an independent project, not made or supported by Texecom.

## Licence

[MIT](LICENSE).
