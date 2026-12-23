/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Address of the multiplayer relay, e.g. wss://olin-simulator-relay.<you>.workers.dev (see relay/README.md). */
  readonly VITE_MULTIPLAYER_URL?: string;
}
