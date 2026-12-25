export const TOWNS = [
  ['Midland', 44.7505, -79.885, 1], ['Penetanguishene', 44.7695, -79.9345, 1], ['Victoria Harbour', 44.7510, -79.7720, 2], ['Waubaushene', 44.7540, -79.7070, 2], ['Coldwater', 44.7080, -79.6410, 2],
  ['Port Severn', 44.8030, -79.7200, 2], ['Honey Harbour', 44.8700, -79.8170, 2], ['Balm Beach', 44.7560, -80.0890, 2], ['Lafontaine', 44.7560, -80.0400, 3], ['Elmvale', 44.5830, -79.8660, 2],
  ['Wasaga Beach', 44.5206, -80.0167, 1], ['Collingwood', 44.5008, -80.2169, 1], ['Barrie', 44.3894, -79.6903, 1], ['Orillia', 44.6080, -79.4200, 1], ['Parry Sound', 45.3440, -80.0350, 1],
  ['Craighurst', 44.5120, -79.6980, 3], ['Meaford', 44.6070, -80.5930, 2], ['Owen Sound', 44.5690, -80.9400, 1], ['Gravenhurst', 44.9170, -79.3730, 2], ['Tobermory', 45.2530, -81.6650, 1],
].map(([name, lat, lon, rank]) => ({ name, lat, lon, rank }));
// The town water level gauges (Canadian Hydrographic Service), read by engine/gauges.mjs and by web/worker.js.
export const GAUGES = [
  { key: 'midland', name: 'Midland', id: '5cebf1e23d0f4a073c4bc102', lat: 44.752883, lon: -79.887967 },
  { key: 'collingwood', name: 'Collingwood', id: '5cebf1e43d0f4a073c4bc397', lat: 44.508407, lon: -80.220098 },
  { key: 'parrysound', name: 'Parry Sound', id: '5cebf1e43d0f4a073c4bc487', lat: 45.33855, lon: -80.035882 },
  { key: 'tobermory', name: 'Tobermory', id: '5cebf1e43d0f4a073c4bc39d', lat: 45.256768, lon: -81.662811 },
  { key: 'littlecurrent', name: 'Little Current', id: '5cebf1e43d0f4a073c4bc391', lat: 45.980533, lon: -81.924483 },
];
