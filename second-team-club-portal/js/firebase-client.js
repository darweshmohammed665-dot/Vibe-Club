/**
 * firebase-client.js — Firebase App, Auth, and Firestore initializer for Vanilla JS
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  GoogleAuthProvider,
  OAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  updateProfile,
  signOut
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getFirestore,
  initializeFirestore,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getCountFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  runTransaction,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

const BOOTSTRAPPED_ADMIN_EMAILS = ['moamenmowafy1@gmail.com', 'eissamostafa294@gmail.com'];
const BOOTSTRAPPED_ADMIN_EMAIL = BOOTSTRAPPED_ADMIN_EMAILS[0];

function isBootstrappedAdminEmail(email) {
  return Boolean(email && BOOTSTRAPPED_ADMIN_EMAILS.includes(String(email).trim().toLowerCase()));
}

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
});

async function initClubFirebase() {
  const resp = await fetch('/firebase-applet-config.json', { cache: 'no-store' });
  if (!resp.ok) {
    throw new Error('تعذر تحميل ملف إعدادات Firebase.');
  }
  const firebaseConfig = await resp.json();

  const app = initializeApp(firebaseConfig);
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  let db;
  try {
    db = initializeFirestore(
      app,
      { experimentalForceLongPolling: true, useFetchStreams: false },
      dbId
    );
  } catch {
    db = getFirestore(app, dbId);
  }
  const auth = getAuth(app);

  let dbReachable = true;
  let lastDbError = '';
  let adminRulePending = false;

  function buildErrorInfo(error, operationType, path) {
    const user = auth.currentUser;
    return {
      error: error instanceof Error ? error.message : String(error),
      authInfo: {
        userId: user ? user.uid : null,
        email: user ? user.email : null,
        emailVerified: user ? user.emailVerified : null,
        isAnonymous: user ? user.isAnonymous : null,
        tenantId: user ? user.tenantId : null,
        providerInfo:
          user && Array.isArray(user.providerData)
            ? user.providerData.map((provider) => ({
                providerId: provider.providerId,
                email: provider.email
              }))
            : []
      },
      operationType,
      path
    };
  }

  function handleFirestoreError(error, operationType, path) {
    const errInfo = buildErrorInfo(error, operationType, path);
    console.error('Firestore Error: ', JSON.stringify(errInfo));
    throw new Error(JSON.stringify(errInfo));
  }

  async function testConnection() {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      dbReachable = true;
      lastDbError = '';
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('the client is offline')) {
        dbReachable = false;
        lastDbError = msg;
        console.error('Please check your Firebase configuration.');
      }
    }
  }
  testConnection();

  let currentSession = null;

  function detectProvider(user) {
    const providerId = user?.providerData?.[0]?.providerId || '';
    if (providerId === 'google.com') return 'google';
    if (providerId === 'apple.com') return 'apple';
    return 'local';
  }

  async function checkIsAdmin(user) {
    if (!user) return false;
    if (isBootstrappedAdminEmail(user.email) && user.emailVerified) {
      return true;
    }
    if (!dbReachable) return false;
    try {
      const adminSnap = await getDoc(doc(db, 'admins', user.uid));
      return adminSnap.exists();
    } catch {
      return false;
    }
  }

  const profileSyncLocks = new Map();
  const adminSyncLocks = new Map();

  function runWithUidLock(lockMap, uid, task) {
    const prev = lockMap.get(uid) || Promise.resolve();
    const next = prev.catch(() => {}).then(task);
    lockMap.set(uid, next);
    next.finally(() => {
      if (lockMap.get(uid) === next) {
        lockMap.delete(uid);
      }
    });
    return next;
  }

  async function ensureBootstrappedAdminDoc(user) {
    if (
      !user ||
      !user.emailVerified ||
      !isBootstrappedAdminEmail(user.email) ||
      !dbReachable
    ) {
      return false;
    }

    return runWithUidLock(adminSyncLocks, user.uid, async () => {
      const adminRef = doc(db, 'admins', user.uid);
      try {
        const adminSnap = await getDoc(adminRef);
        if (adminSnap.exists()) {
          adminRulePending = false;
          return true;
        }
        await setDoc(adminRef, {
          uid: user.uid,
          grantedBy: 'bootstrap',
          createdAt: serverTimestamp()
        });
        adminRulePending = false;
        return true;
      } catch (error) {
        const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
        if (error?.code === 'permission-denied' || msg.includes('permission')) {
          adminRulePending = true;
        }
        handleFirestoreError(error, OperationType.WRITE, `admins/${user.uid}`);
      }
    });
  }

  async function syncProfileForVerifiedUser(user, overrides = null) {
    if (!user || !user.emailVerified) return null;
    if (!dbReachable && lastDbError) {
      throw new Error(lastDbError);
    }

    const uid = user.uid;
    return runWithUidLock(profileSyncLocks, uid, async () => {
      const userRef = doc(db, 'users', uid);
      const memberPublicRef = doc(db, 'members_public', uid);

      let pending = overrides;
      if (!pending) {
        try {
          const rawPending = sessionStorage.getItem(`pending_profile_${uid}`);
          if (rawPending) pending = JSON.parse(rawPending);
        } catch {
          pending = null;
        }
      }

      let userSnap;
      let memberPublicSnap;
      try {
        [userSnap, memberPublicSnap] = await Promise.all([
          getDoc(userRef),
          getDoc(memberPublicRef)
        ]);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `users/${uid}`);
      }

      if (userSnap.exists()) {
        const data = userSnap.data();
        dbReachable = true;
        lastDbError = '';

        // If user just signed in with academic fields not yet saved, update only allowed keys
        const nextCollege = (pending?.college || '').slice(0, 140);
        const nextDept = (pending?.department || '').slice(0, 140);
        if (nextCollege && nextDept && (!data.college || !data.department)) {
          const nextFaculty = `${nextCollege} — ${nextDept}`.slice(0, 280);
          try {
            const updateBatch = writeBatch(db);
            updateBatch.update(userRef, {
              college: nextCollege,
              department: nextDept,
              faculty: nextFaculty,
              updatedAt: serverTimestamp()
            });
            if (memberPublicSnap.exists()) {
              updateBatch.update(memberPublicRef, {
                college: nextCollege,
                department: nextDept,
                updatedAt: serverTimestamp()
              });
            } else {
              updateBatch.set(memberPublicRef, {
                uid,
                name: data.name || 'عضو النادي',
                accountType: data.accountType === 'عضو نادي' ? 'عضو نادي' : 'طالب',
                college: nextCollege,
                department: nextDept,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
              });
            }
            await updateBatch.commit();
            try {
              sessionStorage.removeItem(`pending_profile_${uid}`);
            } catch {
              // Ignore storage cleanup errors
            }
            return {
              id: uid,
              uid,
              ...data,
              college: nextCollege,
              department: nextDept,
              faculty: nextFaculty
            };
          } catch {
            // Return existing profile even if optional academic update fails
          }
        } else if (!memberPublicSnap.exists()) {
          try {
            const fallbackPublic = {
              uid,
              name: data.name || 'عضو النادي',
              accountType: data.accountType === 'عضو نادي' ? 'عضو نادي' : 'طالب',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            };
            if (data.college) fallbackPublic.college = String(data.college).slice(0, 140);
            if (data.department) fallbackPublic.department = String(data.department).slice(0, 140);
            await setDoc(memberPublicRef, fallbackPublic);
          } catch {
            // Non-fatal if public mirror already exists or cannot be backfilled
          }
        }

        return { id: uid, uid, ...data };
      }

      const email = (pending?.email || user.email || '').trim().toLowerCase();
      const rawName = (pending?.name || user.displayName || (email ? email.split('@')[0] : 'عضو النادي')).trim();
      const safeName = rawName.length >= 2 ? rawName.slice(0, 120) : `${rawName} عضو`.slice(0, 120);
      const accountType = pending?.accountType === 'عضو نادي' ? 'عضو نادي' : 'طالب';
      const college = (pending?.college || '').slice(0, 140);
      const department = (pending?.department || '').slice(0, 140);
      const faculty =
        college && department ? `${college} — ${department}` : college || department || '';
      const authProvider = pending?.authProvider || detectProvider(user);

      const privatePayload = {
        uid,
        name: safeName,
        email: email || `${uid}@club.local`,
        accountType,
        authProvider,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      if (college) privatePayload.college = college;
      if (department) privatePayload.department = department;
      if (faculty) privatePayload.faculty = faculty.slice(0, 280);

      const publicPayload = {
        uid,
        name: safeName,
        accountType,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      if (college) publicPayload.college = college;
      if (department) publicPayload.department = department;

      try {
        const batch = writeBatch(db);
        batch.set(userRef, privatePayload);
        if (memberPublicSnap.exists()) {
          const pubUpdate = {
            name: safeName,
            updatedAt: serverTimestamp()
          };
          if (college) pubUpdate.college = college;
          if (department) pubUpdate.department = department;
          batch.update(memberPublicRef, pubUpdate);
        } else {
          batch.set(memberPublicRef, publicPayload);
        }
        await batch.commit();
        dbReachable = true;
        lastDbError = '';
        try {
          sessionStorage.removeItem(`pending_profile_${uid}`);
        } catch {
          // Ignore storage cleanup errors
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
      }

      return {
        id: uid,
        uid,
        name: safeName,
        email: privatePayload.email,
        accountType,
        college,
        department,
        faculty,
        authProvider
      };
    });
  }

  function withTimeout(promise, ms) {
    return Promise.race([
      promise,
      new Promise((resolve) => setTimeout(() => resolve({ __timedOut: true }), ms))
    ]);
  }

  async function buildSession(user, overrides = null) {
    if (!user) {
      currentSession = null;
      return null;
    }

    const isBootstrappedAdmin =
      Boolean(isBootstrappedAdminEmail(user.email) && user.emailVerified);

    let isAdmin = isBootstrappedAdmin;
    let profile = null;

    if (dbReachable) {
      const syncTask = (async () => {
        const [adminDocEnsured, adminCheckResult, profileResult] = await Promise.all([
          isBootstrappedAdmin
            ? ensureBootstrappedAdminDoc(user).catch(() => false)
            : Promise.resolve(false),
          isBootstrappedAdmin ? Promise.resolve(true) : checkIsAdmin(user),
          user.emailVerified
            ? syncProfileForVerifiedUser(user, overrides).catch((err) => {
                const msg = err instanceof Error ? err.message : String(err);
                if (msg.includes('offline') || msg.includes('unavailable')) {
                  dbReachable = false;
                }
                lastDbError = msg;
                return null;
              })
            : Promise.resolve(null)
        ]);
        const adminResult = isBootstrappedAdmin || adminDocEnsured || adminCheckResult;
        return { adminResult, profileResult };
      })();

      const raced = await withTimeout(syncTask, 2500);
      if (raced && !raced.__timedOut) {
        isAdmin = raced.adminResult;
        profile = raced.profileResult;
      } else {
        // Firestore did not answer promptly (likely database not created yet); resolve Auth session immediately
        dbReachable = false;
        lastDbError = lastDbError || 'Firestore timeout';
        syncTask.then(({ adminResult, profileResult }) => {
          if (profileResult || adminResult !== isAdmin) {
            dbReachable = true;
            lastDbError = '';
            currentSession = {
              id: user.uid,
              uid: user.uid,
              name: profileResult?.name || user.displayName || user.email?.split('@')[0] || 'مستخدم',
              email: profileResult?.email || user.email || '',
              photoURL: user.photoURL || '',
              emailVerified: Boolean(user.emailVerified),
              accountType: profileResult?.accountType || (adminResult ? 'عضو نادي' : 'طالب'),
              college: profileResult?.college || '',
              department: profileResult?.department || '',
              faculty: profileResult?.faculty || '',
              authProvider: profileResult?.authProvider || detectProvider(user),
              isAdmin: adminResult,
              dbReachable: true
            };
            window.dispatchEvent(new CustomEvent('club-auth-changed', { detail: currentSession }));
          }
        }).catch(() => {});
      }
    }

    currentSession = {
      id: user.uid,
      uid: user.uid,
      name: profile?.name || user.displayName || user.email?.split('@')[0] || 'مستخدم',
      email: profile?.email || user.email || '',
      photoURL: user.photoURL || '',
      emailVerified: Boolean(user.emailVerified),
      accountType: profile?.accountType || (isAdmin ? 'عضو نادي' : 'طالب'),
      college: profile?.college || '',
      department: profile?.department || '',
      faculty: profile?.faculty || '',
      authProvider: profile?.authProvider || detectProvider(user),
      isAdmin,
      dbReachable
    };

    return currentSession;
  }

  let initialResolved = false;
  let resolveInitialAuth;
  const initialAuthPromise = new Promise((resolve) => {
    resolveInitialAuth = resolve;
  });

  onAuthStateChanged(auth, async (user) => {
    try {
      await buildSession(user);
    } catch (err) {
      console.error('Auth state sync error:', err);
    }

    window.dispatchEvent(new CustomEvent('club-auth-changed', { detail: currentSession }));

    if (!initialResolved) {
      initialResolved = true;
      resolveInitialAuth(currentSession);
    }
  });

  await initialAuthPromise;

  return {
    app,
    auth,
    db,
    firebaseConfig,
    BOOTSTRAPPED_ADMIN_EMAIL,
    BOOTSTRAPPED_ADMIN_EMAILS,
    isBootstrappedAdminEmail,
    OperationType,
    handleFirestoreError,
    getDbStatus: () => ({ reachable: dbReachable, error: lastDbError, adminRulePending }),
    getSession: () => currentSession,
    refreshSession: async (overrides = null) => {
      if (auth.currentUser) {
        await auth.currentUser.reload();
      }
      return buildSession(auth.currentUser, overrides);
    },
    syncProfileForVerifiedUser,
    authFns: {
      signInWithPopup,
      GoogleAuthProvider,
      OAuthProvider,
      createUserWithEmailAndPassword,
      signInWithEmailAndPassword,
      sendEmailVerification,
      updateProfile,
      signOut
    },
    firestoreFns: {
      collection,
      doc,
      getDoc,
      getDocs,
      getCountFromServer,
      setDoc,
      updateDoc,
      deleteDoc,
      writeBatch,
      runTransaction,
      query,
      where,
      orderBy,
      limit,
      serverTimestamp
    }
  };
}

window.ClubFirebaseReady = initClubFirebase();
window.dispatchEvent(new Event('club-firebase-ready'));
