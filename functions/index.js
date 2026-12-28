'use strict';
const { onCall } = require('firebase-functions/v2/https');
const { initializeApp } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const { handleClaimScan } = require('./claim-scan');

initializeApp();

/* Reads odometer photos, receipts and Touch 'n Go statements for the Salesman Claim app.
   { kind: 'odometer' | 'receipt' | 'tng', category?, images: [{ mediaType, dataBase64 }] } */
exports.claimScanReceipt = onCall(
  {
    region: 'asia-southeast1',
    memory: '512MiB',
    timeoutSeconds: 120,
    maxInstances: 5,
    concurrency: 10,                                // each request can hold about 10 MB of photos
    cors: ['https://hydrotech3386.github.io'],      // the emulator allows every origin
  },
  request => handleClaimScan(request, { db: getDatabase(), env: process.env, fetchFn: fetch })
);
