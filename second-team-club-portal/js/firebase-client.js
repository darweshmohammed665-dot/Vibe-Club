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

const BOOTSTRAPPED_ADMIN_EMAIL = 'moamenmowafy1@gmail.com';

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
  const db = getFirestore(app, dbId);
  const auth = getAuth(app);

  let dbReachable = true;
  let lastDbError = '';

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
      if (msg.includes('the client is offline') || msg.includes('NOT_FOUND')) {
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
    if (user.email && user.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL && user.emailVerified) {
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

  async function ensureBootstrappedAdminDoc(user) {
    if (
      !user ||
      !user.emailVerified ||
      !user.email ||
      user.email.toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL ||
      !dbReachable
    ) {
      return false;
    }

    const adminRef = doc(db, 'admins', user.uid);
    try {
      const adminSnap = await getDoc(adminRef);
      if (adminSnap.exists()) {
        return true;
      }
      await setDoc(adminRef, {
        uid: user.uid,
        grantedBy: 'bootstrap',
        createdAt: serverTimestamp()
      });
      return true;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `admins/${user.uid}`);
    }
  }

  async function syncProfileForVerifiedUser(user, overrides = null) {
    if (!user || !user.emailVerified) return null;
    if (!dbReachable && lastDbError) {
      throw new Error(lastDbError);
    }

    const uid = user.uid;
    const userRef = doc(db, 'users', uid);
    let userSnap;
    try {
      userSnap = await getDoc(userRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `users/${uid}`);
    }

    if (userSnap.exists()) {
      const data = userSnap.data();
      dbReachable = true;
      lastDbError = '';
      return { id: uid, uid, ...data };
    }

    let pending = overrides;
    if (!pending) {
      try {
        const rawPending = sessionStorage.getItem(`pending_profile_${uid}`);
        if (rawPending) pending = JSON.parse(rawPending);
      } catch {
        pending = null;
      }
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
      batch.set(doc(db, 'members_public', uid), publicPayload);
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
      Boolean(user.email && user.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL && user.emailVerified);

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
                dbReachable = false;
                lastDbError = err instanceof Error ? err.message : String(err);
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
    OperationType,
    handleFirestoreError,
    getDbStatus: () => ({ reachable: dbReachable, error: lastDbError }),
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
