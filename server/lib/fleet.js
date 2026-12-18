/* The college fleet: exactly two buses. This is the single source of the production data that
 * migration 006 writes into the database (and that docs/DATABASE.md lists).
 *
 * Stop names and their order are exactly as supplied by the transport office.
 * No GPS coordinates are known for the stops yet, so none are stored (lat/lng stay NULL).
 * Coordinates can be added later in Admin > Buses > Stops; nothing in the system invents them. */
'use strict';

const FLEET = [
  {
    busNumber: 'GBA895',
    routeCode: 'GBA-895',
    routeName: 'GBA895 route',
    colour: 'Yellow',
    trackingMethod: 'phone',                       /* driver's mobile GPS only: no physical tracker in this bus */
    driver: { name: 'Saim Bilal', phone: '03110486385', username: 'saim.bilal' },
    conductor: { name: 'Syed Abdullah', phone: '03244567156' },
    tracker: null,
    stops: ['Moin u din pur', 'Sook kallan', 'Pindi Hasna', 'Ladda Sadda', 'Gilli Wala', 'Pindi Loharan', 'Noora Mandheleya',
      'Kot Nikka', 'Kherian Wali', 'Sheikh Pur', 'Chak Sada', 'Manzoor Marque', 'Churasta', 'New Gilla Wala', 'Gilla Wala']
  },
  {
    busNumber: 'GTG70',
    routeCode: 'GTG-70',
    routeName: 'GTG70 route',
    colour: 'White',
    trackingMethod: 'tracker_with_phone_backup',   /* J16 tracker is primary, driver's phone is the backup */
    driver: { name: 'Atif Nawaz', phone: '03016363945', username: 'atif.nawaz' },
    conductor: null,
    tracker: { imei: '865023073370427', model: 'J16', label: 'J16 tracker (GTG70)' },
    stops: ['Banth (Nawab Marque)', 'Area Gate', 'Ram Talai Chowk', 'Larri Adda', 'GTS Chowk', 'Eid Gah', 'Jattu aqall', 'Service Mor',
      'Shadman colony', 'Usman Plaza', 'Jail Chowk', 'Taimoor Chowk', 'Airport Chowk', 'Model Town', 'Purani Chungi', 'Kachehri Chowk',
      'Bakar Khana Pulli', 'Lal wadi', 'Sook Kalan', 'Kala Chak']
  }
];

/* the three sample buses of the original project (fake drivers, sketched routes) */
const SAMPLE_BUSES = ['Bus 12', 'Bus 07', 'Bus 21'];
const SAMPLE_ROUTES = ['R-12', 'R-07', 'R-21'];

/* 03xxxxxxxxx -> +923xxxxxxxxx (the format user accounts use) */
const intlPhone = p => (/^03\d{9}$/.test(p) ? '+92' + p.slice(1) : p);

module.exports = { FLEET, SAMPLE_BUSES, SAMPLE_ROUTES, intlPhone };
