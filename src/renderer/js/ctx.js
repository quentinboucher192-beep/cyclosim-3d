// Shared application context (avoids circular imports between screens).
export const app = {
  devices: null, // DeviceManager
  navigate: null, // (tab) => void
  openRide: null, // (opts) => void
  openReplay: null, // (rideId) => void
  refreshSidebar: null,
  version: '',
};
