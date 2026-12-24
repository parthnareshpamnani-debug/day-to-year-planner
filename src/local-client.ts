// Local development uses the planner's device storage without cloud sign-in.
const unavailable = async (): Promise<never> => {
  throw new Error('Cloud sync is available in the hosted AppDeploy version.');
};

export const auth = {
  getUser: async () => null,
  signInWithRedirect: unavailable,
  signOut: unavailable,
};

export const api = {
  get: unavailable,
  put: unavailable,
  post: unavailable,
};

// Push reminders require the hosted AppDeploy runtime.
export const notifications = {
  subscribe: unavailable,
  unsubscribe: async () => {},
  onMessage: (_callback: () => void) => () => {},
};
