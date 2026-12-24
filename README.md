# Day to Year Planner

A responsive, installable planner for daily and weekly routines, workouts, study trees, hydration, and skincare.

[Open the live planner](https://day-to-year-planner-iarccx.v2.appdeploy.ai/)

## Features

- Plan activities on the calendar and move items between days.
- Organize workouts, attach exercise images, and repeat weekly movement changes.
- Create study trees and edit, move, or complete topics and subtopics, including the AI study tree.
- Schedule study sessions from the tree and keep them linked to the planner.
- Log water with a filling glass and manage skincare routines.
- Switch between light and dark themes.
- Save on the current device. The hosted version also supports account-based cloud sync.
- Use the web app manifest and service worker for an installable mobile experience.

## Run locally

Requirements are Node.js 20.19+ or 22.12+ and npm.

```sh
npm install
npm run dev:local
```

Open the URL printed by Vite. The local development configuration uses browser storage. Account sign-in and cloud sync require the hosted AppDeploy integration.

To build and preview the local version:

```sh
npm run build:local
npm run preview
```

The production build is written to `dist/`. For installability, serve it over HTTPS or from localhost. Browser storage is specific to each browser and device.

## Hosted integration

The original hosted configuration imports `@appdeploy/client` in `index.html` and `@appdeploy/sdk` in `backend/index.ts`. These integrations require the AppDeploy runtime. The local configuration aliases only the client module to a local-only adapter and does not provide a cloud backend.

The backend exposes planner load/save and exercise-image upload routes. Hosted account sync requires the platform's authentication, database, and storage services. The source repository alone does not provision those services.

## Project structure

```text
index.html                    Planner interface, styles, and application logic
backend/index.ts              Hosted planner and image routes
src/main.ts                   Vite entry support
src/styles.css                Tailwind directives
src/local-client.ts           Local-only client adapter
public/manifest.webmanifest   Web app manifest
public/service-worker.js      Offline shell caching
public/icons/                 App icon
public/resources/             Mobile app icons
public/.well-known/           Android web-link association
tests/tests.json              Hosted QA scenarios
vite.config.ts                Hosted Vite configuration
vite.local.config.ts          Local development configuration
```

## Mobile

Open the live planner in a mobile browser and use its install or Add to Home Screen option when available. The repository includes web-app assets and the existing Android association metadata. It does not include an Android project, signed APK, or signing key. A separately built Android wrapper needs its own matching association and signing setup.

## QA scenarios

`tests/tests.json` contains the hosted QA scenarios. They document expected flows for the platform's QA runner and are not an npm test suite.
