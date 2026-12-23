// Shared application context (avoids circular imports between screens).
export const app = {
  devices: null, // DeviceManager
  navigate: null, // (tab) => void
  openRide: null, // (opts) => void
  openReplay: null, // (rideId) => void
  refreshSidebar: null,
  segment: null, // what the "Segments" screen must show first: { id }, or { routeId } to make a new one
  version: '',
};
