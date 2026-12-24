# Day to Year Planner

A responsive, installable planner for daily routines, workouts, study trees, hydration, and skincare.

[Open the live planner](https://day-to-year-planner-iarccx.v2.appdeploy.ai/)

## Features

- Plan activities in day, week, month and year views.
- Move, shuffle and repeat weekly workouts, with images for individual exercises.
- Create and edit study trees, organize branches and schedule linked study sessions.
- Track water with a filling glass and manage morning and evening skincare.
- Switch between light and dark themes.
- Sync planner data across signed-in devices and enable mobile push reminders.
- Ask the planner assistant to add, edit, complete, remove, move or swap activities, shift unfinished plans, log water or summarize a day. Changes have a preview and an undo option. Clear changes can be applied automatically, while removals still require review.
- Common commands work through a local interpreter on the server. More complex requests use the hosted AI service when available. Unclear requests leave the planner unchanged.

## Run locally

Requirements are Node.js 20.19+ or 22.12+ and npm.

```sh
npm install
npm run dev:local
```

Open the URL printed by Vite. Local mode uses browser storage. Account sync, the assistant and push reminders require the hosted AppDeploy runtime.

```sh
npm run build:local
npm run preview
```

The build is written to `dist/`. Serve over HTTPS or localhost for installability. Browser storage is specific to each browser and device.

## Hosted integration

The hosted interface imports `@appdeploy/client`. The backend imports `@appdeploy/sdk` for authentication, database storage, AI interpretation, image storage and notifications. The scheduled reminder handler runs through the hosted cron configuration in `cron.json`. Sign in, enable notifications and set the correct time zone in the assistant to receive reminders on a supported device. Delivery depends on browser and operating system support.

The source repository alone does not provision these hosted services. The local adapter deliberately does not provide cloud accounts or push notifications.

## Project structure

```text
index.html                     Planner interface and interaction logic
backend/index.ts               Hosted planner and image routes
backend/planner-assistant.ts   Assistant actions, reminders and undo
cron.json                      Hosted reminder schedule
src/local-client.ts            Local-only client adapter
public/manifest.webmanifest    Web app manifest
public/service-worker.js      App shell caching
public/icons/                  App icon
public/resources/              Mobile app icons
public/.well-known/            Android web-link association
tests/tests.json               Hosted QA scenarios
vite.config.ts                 Hosted Vite configuration
vite.local.config.ts           Local development configuration
```

## Mobile

Open the live planner on your phone and use the browser's install or Add to Home Screen option when available. The existing Android wrapper loads the hosted planner, so online updates appear without rebuilding the wrapper. This repository does not include the Android project or signing key.

## QA scenarios

`tests/tests.json` documents flows for the hosted QA runner. It is not an npm test suite.
