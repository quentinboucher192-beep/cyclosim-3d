// Shared application context (avoids circular imports between screens).
export const app = {
  devices: null, // DeviceManager
  navigate: null, // (tab) => void
  openRide: null, // (opts) => void
  openReplay: null, // (rideId, { passage, others, film, back }) => void: a passage over a segment, alone or with others (see screens/replay.js), and the way back when it is not the history
  refreshSidebar: null,
  segment: null, // what the "Segments" screen must show first: { id }, or { routeId } to make a new one
  version: '',
};
