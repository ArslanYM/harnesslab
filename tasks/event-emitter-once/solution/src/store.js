import { EventEmitter } from './emitter.js';

export function createStore(initialState) {
  let state = initialState;
  const events = new EventEmitter();
  return {
    getState() {
      return state;
    },
    setState(patch) {
      const prev = state;
      state = { ...state, ...patch };
      events.emit('change', state, prev);
    },
    subscribe(listener) {
      events.on('change', listener);
      return () => {
        events.off('change', listener);
      };
    },
  };
}
