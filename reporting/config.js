window.MS = window.MS || {};
MS.config = {
  appName: 'Reporting',
  appVersion: '0.3.0',
  idlePodiumSeconds: 120,     // podium returns to the start screen after this much inactivity
  idleStaffSeconds: 300,      // staff area locks after this much inactivity
  confirmSeconds: 10,         // "thanks" screen auto-closes
  maxFailedPins: 5, lockoutSeconds: 60,
  autoBackupDelaySeconds: 20, // after a change, wait this long, then write the backup file
  photoMaxPx: 1024, photoQuality: 0.65,
  // Optional staff list. Empty = any initials (1-8 letters/digits) are accepted after the PIN and recorded in history.
  // Fill in to restrict logins to known people:  [{ suffix: 'js', name: 'John Smith' }]
  staff: [],
  expiryWarnDays: 30,         // dashboard lists consumables expiring within this many days
  // Student/staff ID check. Format not decided yet, so any 3-32 letters/digits are accepted.
  idHelp: 'Please enter your ID number (3 to 32 letters or digits), or scan your card.',
};
