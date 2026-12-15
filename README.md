# Linux Open Day

An interactive event platform created for the Hyper Team volunteer group. The project connects activities from the university's Linux Open Day, records participant engagement, and gives students a hands-on introduction to Linux servers running locally on WSL 2.

## Project Goals

- Bring event activities and participant interactions together in one website.
- Record participant activity and display event and server information on a dashboard.
- Demonstrate how a locally hosted Linux server can serve users on other devices.
- Introduce students to Linux and server concepts through interactive activities.

## Features

- Participant registration and identity persistence across disconnects.
- Real-time event interactions, including challenges, rewards, and demonstrations.
- A dashboard with participant and server metrics, including connection count, memory usage, process RSS, and estimated CPU usage.
- Educational Linux demonstrations and an allowlisted terminal command feature.
- Static frontend served by the NestJS application.

## Technology

- **Backend:** NestJS with the Express platform
- **HTTP API:** REST endpoints for commands and metrics
- **Real-time communication:** Socket.IO, using WebSocket with polling as a supported transport
- **Frontend:** HTML, CSS, and JavaScript
- **Runtime environment:** Node.js running locally on a laptop through WSL 2
- **External access during the event:** An ngrok tunnel configured with a reserved domain

## Architecture

The NestJS server serves the frontend and exposes both HTTP endpoints and Socket.IO events. REST is used for request-and-response operations such as retrieving metrics and submitting an educational terminal command. Socket.IO supports real-time participant activity and event updates.

Participant records are stored in `data/participants.json`, while the browser keeps the participant identity so it can be restored after a disconnect.

The application listens on port `3000` by default. When running inside WSL 2, it can be reached from the host or devices on the same network using the appropriate WSL or laptop address. For access outside the local network during the event, the server was made available through an ngrok tunnel using the project's configured domain and account credentials. Keep ngrok credentials private and only expose the service when needed.

## Run Locally

From the project directory in WSL 2:

```bash
npm install
npm run start:dev
```

Open `http://localhost:3000` on the laptop. To access it from another device on the same Wi-Fi network, use the laptop's or WSL 2 environment's reachable address followed by `:3000`. Network and firewall configuration may be required.

To build and run the compiled application:

```bash
npm run build
npm start
```

The server uses port `3000` by default. Set the `PORT` environment variable to use another port.

## API Overview

- `GET /api/metrics` — returns the current monitoring snapshot.
- `POST /terminal/execute` — handles an educational terminal command. Input is restricted to an allowlist; arbitrary shell commands are not accepted.
- Socket.IO events — support real-time participant and event interactions.

## Testing and Validation

The project was tested with the AI agent's testing workflow, then manually from multiple devices. The event coach responsible for the activity and other event members also tried the site. During the event, students used the platform and responded positively to it.

To run the project's available checks:

```bash
npm run build
npm test
```

## Development and Contributions

I developed the project independently for the Hyper Team volunteer group, using GitHub Copilot AI as a development assistant under my direction and supervision. The information challenge activity was created by another contributor and integrated into the project.

## Challenge During the Event

Unreliable Wi-Fi at the university initially caused the server to respond slowly and disconnect intermittently. After discussing the issue with the team coaches, they prioritized the laptop's Wi-Fi access. The connection improved, and the server then ran smoothly for the event.

## Educational Demonstrations

The platform can be used to discuss the difference between `localhost`, `0.0.0.0`, and a network IP address, as well as how a WSL 2-hosted service can be reached from other devices. The server also provides limited demonstrations of Linux commands and system metrics for educational use.
