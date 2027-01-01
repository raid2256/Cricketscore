// 1. Export JSON from your scorer.

// 2. Open the downloaded .json file and copy everything inside it.

// 3. Replace `null` below with what you copied.



const SHARED_BACKUP = null;



// --- Leave this part alone ---

const SHARED_TEAMS = (SHARED_BACKUP && SHARED_BACKUP.data && Array.isArray(SHARED_BACKUP.data.teams))

? SHARED_BACKUP.data.teams

: [];



const SHARED_MATCHES = (SHARED_BACKUP && SHARED_BACKUP.data && Array.isArray(SHARED_BACKUP.data.history))

? SHARED_BACKUP.data.history

: []; this??
