import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Navbar from './components/Navbar';
import Dashboard from './components/Dashboard';
import TaskManager from './components/TaskManager';
import PrioritizerView from './components/PrioritizerView';
import ScheduleCalendar from './components/ScheduleCalendar';
import AnalyticsView from './components/AnalyticsView';
import PlanMyDay from './components/PlanMyDay';
import TaskModal from './components/TaskModal';
import SettingsModal from './components/SettingsModal';
import ProfilePanel from './components/ProfilePanel';
import AuthView from './components/AuthView';
import ConfirmModal from './components/ConfirmModal';

import { storageService, DEFAULT_WEIGHTS } from './services/storageService';
import { authService } from './services/authService';
import { cloudSync, isCloudEnabled } from './services/cloudSync';
import { dateKey } from './services/dayPlanner';
import { openedFromRecoveryLink } from './services/supabaseClient';
import { prioritizeTasks } from './services/prioritizationEngine';
import { buildNextOccurrence } from './services/recurrence';
import { startTimerUpdates, stopTimerUpdates, isTimerRunning, trackedMinutes, formatMinutes } from './services/timeTracking';
import { formatDeadline } from './data/taskOptions';
import { 
  generateNotifications, 
  playNotificationSound,
  startReminderScheduler
} from './services/notificationService';

export default function App() {
  // Simulated Authentication Session State
  // A reset-password link always starts at the "Set a new password" screen, not signed in
  const [currentUser, setCurrentUser] = useState(() => (openedFromRecoveryLink ? null : authService.getCurrentUser()));

  // Load tasks and settings from localStorage
  const [tasks, setTasks] = useState(() => storageService.getTasks(currentUser?.id));
  const [settings, setSettings] = useState(() => storageService.getSettings());
  const [activeTab, setActiveTab] = useState('dashboard');
  const [taskManagerFilter, setTaskManagerFilter] = useState('all');

  // Navigation helper that can also preset filters in TaskManager
  const handleNavigateWithFilter = (tab, filter = 'all') => {
    setActiveTab(tab);
    if (filter) {
      setTaskManagerFilter(filter);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Modals state
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [taskToEdit, setTaskToEdit] = useState(null);
  const [newTaskDate, setNewTaskDate] = useState(null);
  // Profile (identity) and Settings (preferences, security, data) are separate panels;
  // opening one always closes the other
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState('general');

  const openProfile = () => {
    setIsSettingsModalOpen(false);
    setIsProfileOpen(true);
  };

  const openSettings = (section = 'general') => {
    setIsProfileOpen(false);
    setSettingsSection(section);
    setIsSettingsModalOpen(true);
  };

  // Reusable confirmation modal state
  const [confirmDialog, setConfirmDialog] = useState({
    isOpen: false,
    title: '',
    message: '',
    confirmText: 'Confirm',
    cancelText: 'Cancel',
    confirmVariant: 'primary',
    onConfirm: null
  });

  // Transient Toast Notification
  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 3500);
  }, []);

  // Follow the device's light/dark setting, including changes while the app is open
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.setAttribute('data-theme', query.matches ? 'dark' : 'light');
    apply();
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, []);

  // ---- Cloud auto-save (Supabase) ----
  // syncStatus: 'local' (no cloud configured) | 'loading' | 'saving' | 'saved' | 'offline'
  //   | 'retrying' (a save failed, trying again automatically) | 'error' (gave up; edits are kept on this device)
  const [syncStatus, setSyncStatus] = useState(isCloudEnabled ? 'loading' : 'local');
  const cloudReadyRef = useRef(false);      // this user's cloud data has been loaded
  const baselineTasksRef = useRef(tasks);   // tasks as last loaded, to spot edits made before loading finished
  const localDirtyRef = useRef(false);      // edits made while offline / before loading, not yet uploaded
  const pendingPushRef = useRef(false);     // a save is queued or in flight
  const lastLoadRef = useRef(0);
  const retryRef = useRef({ timer: null, attempts: 0 });
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;

  // Edits not yet confirmed by the cloud are flagged in localStorage, so a refresh or closed tab
  // cannot let the older cloud copy overwrite them on the next load
  const dirtyKey = (userId) => `priorityfirst_unsynced_${userId}`;
  const markUnsynced = (userId) => { try { localStorage.setItem(dirtyKey(userId), '1'); } catch { /* storage unavailable */ } };
  const clearUnsynced = (userId) => { try { localStorage.removeItem(dirtyKey(userId)); } catch { /* storage unavailable */ } };
  const hasUnsynced = (userId) => { try { return localStorage.getItem(dirtyKey(userId)) === '1'; } catch { return false; } };

  const clearRetry = () => {
    clearTimeout(retryRef.current.timer);
    retryRef.current = { timer: null, attempts: 0 };
  };

  const loadFromCloudRef = useRef(null);
  // Retry a failed load/save automatically: 3s, 8s, 20s, 45s, then every 60s, up to 8 attempts
  const scheduleRetry = (user) => {
    const delays = [3000, 8000, 20000, 45000, 60000, 60000, 60000, 60000];
    const attempt = retryRef.current.attempts;
    clearTimeout(retryRef.current.timer);
    if (attempt >= delays.length) {
      retryRef.current = { timer: null, attempts: attempt };
      setSyncStatus('error');
      return;
    }
    setSyncStatus('retrying');
    retryRef.current = {
      attempts: attempt + 1,
      timer: setTimeout(() => {
        if (navigator.onLine === false) { scheduleRetry(user); return; }
        loadFromCloudRef.current?.(user, { isRetry: true });
      }, delays[attempt])
    };
  };

  const loadFromCloud = useCallback(async (user, { isRetry = false } = {}) => {
    if (!isRetry) clearRetry();
    if (!isCloudEnabled || !user) return;
    cloudReadyRef.current = false;
    lastLoadRef.current = Date.now();
    setSyncStatus('loading');
    try {
      const knownBefore = cloudSync.knownIds(user.id);
      const { tasks: cloudTasks, settings: cloudSettings } = await cloudSync.pull(user.id);
      const normalizedCloud = storageService.saveTasks(cloudTasks, user.id);
      cloudSync.markSynced(user.id, normalizedCloud);

      let nextTasks = normalizedCloud;
      if (hasUnsynced(user.id)) localDirtyRef.current = true;
      const migratedKey = `priorityfirst_cloud_migrated_${user.id}`;
      if (localDirtyRef.current) {
        // Keep edits made while offline: local versions win, cloud-only tasks are kept
        // (a cloud task this session already knew about but that is gone locally was deleted here)
        const localIds = new Set(tasksRef.current.map(t => t.id));
        const merged = new Map(normalizedCloud.filter(t => !knownBefore.has(t.id) || localIds.has(t.id)).map(t => [t.id, t]));
        tasksRef.current.forEach(t => merged.set(t.id, t));
        nextTasks = storageService.saveTasks([...merged.values()], user.id);
      } else if (normalizedCloud.length === 0 && !localStorage.getItem(migratedKey)) {
        // First cloud sign-in: bring over tasks from an older account saved in this browser
        const { tasks: legacyTasks } = authService.getLocalTasksForEmail(user.email);
        if (legacyTasks.length > 0) {
          nextTasks = storageService.saveTasks(legacyTasks, user.id);
          showToast(`Moved ${nextTasks.length} tasks from this device into your account`, 'success');
        }
      }
      localStorage.setItem(migratedKey, 'true');

      if (nextTasks !== normalizedCloud) {
        await cloudSync.pushTasks(user.id, nextTasks);
      }
      localDirtyRef.current = false;
      baselineTasksRef.current = nextTasks;
      setTasks(nextTasks);

      if (cloudSettings) {
        setSettings(storageService.saveSettings(cloudSettings));
      } else {
        await cloudSync.pushSettings(user.id, storageService.getSettings());
      }

      clearUnsynced(user.id);
      clearRetry();
      cloudReadyRef.current = true;
      setSyncStatus('saved');
    } catch (err) {
      console.error('Cloud load failed:', err);
      setSyncStatus('offline');
      scheduleRetry(user);
    }
  }, [showToast]);
  loadFromCloudRef.current = loadFromCloud;

  // Opened from a password-reset email link: show the "Set a new password" screen
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(openedFromRecoveryLink);
  useEffect(() => authService.onPasswordRecovery(() => {
    setIsPasswordRecovery(true);
    setCurrentUser(null);
  }), []);

  // Re-check the saved session and load this user's cloud data on app start
  useEffect(() => {
    if (!isCloudEnabled || !currentUser) return;
    authService.restoreSession().then(user => {
      if (!user) {
        setCurrentUser(null);
        setTasks([]);
        showToast('Your session has ended. Please sign in again.', 'info');
        return;
      }
      setCurrentUser(user);
      loadFromCloud(user);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-save tasks shortly after every change
  useEffect(() => {
    if (!isCloudEnabled || !currentUser) return undefined;
    if (!cloudReadyRef.current) {
      if (tasks !== baselineTasksRef.current) {
        localDirtyRef.current = true;
        markUnsynced(currentUser.id);
      }
      return undefined;
    }
    if (tasks === baselineTasksRef.current) return undefined; // nothing changed since the last load
    markUnsynced(currentUser.id);
    pendingPushRef.current = true;
    const timer = setTimeout(async () => {
      setSyncStatus('saving');
      try {
        await cloudSync.pushTasks(currentUser.id, tasks);
        baselineTasksRef.current = tasks;
        clearUnsynced(currentUser.id);
        setSyncStatus('saved');
      } catch (err) {
        console.error('Cloud save failed:', err);
        // Keep the change locally and retry automatically; the flag above protects it from being overwritten
        cloudReadyRef.current = false;
        localDirtyRef.current = true;
        scheduleRetry(currentUser);
      } finally {
        pendingPushRef.current = false;
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [tasks, currentUser]);

  // Auto-save settings (theme, weights, preferences) to the user's account
  useEffect(() => {
    if (!isCloudEnabled || !currentUser || !cloudReadyRef.current) return undefined;
    const timer = setTimeout(() => {
      cloudSync.pushSettings(currentUser.id, settings).catch(err => {
        console.error('Settings sync failed:', err);
        showToast('Your preferences could not be saved to your account yet. They are kept on this device.', 'error');
      });
    }, 800);
    return () => clearTimeout(timer);
  }, [settings, currentUser, showToast]);

  // Warn before closing the tab while a save is still waiting to reach the cloud
  useEffect(() => {
    if (!isCloudEnabled || !currentUser) return undefined;
    const warn = (event) => {
      if (pendingPushRef.current || localDirtyRef.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [currentUser]);

  // Pick up changes from other devices when returning to the app or coming back online
  useEffect(() => {
    if (!isCloudEnabled || !currentUser) return undefined;
    const refresh = () => {
      if (document.visibilityState !== 'visible' || pendingPushRef.current) return;
      if (cloudReadyRef.current && Date.now() - lastLoadRef.current < 30000) return;
      loadFromCloud(currentUser);
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [currentUser, loadFromCloud]);

  useEffect(() => {
    if (!currentUser) return undefined;
    return startReminderScheduler(tasks, settings, (task) => {
      if (settings.soundAlertsEnabled) playNotificationSound();
      showToast(`Reminder: ${task.title}`, 'info');
    });
  }, [currentUser, tasks, settings, showToast]);

  // Compute prioritized tasks deterministically using active weights
  const rankedTasks = useMemo(() => {
    return prioritizeTasks(tasks, settings.weights || DEFAULT_WEIGHTS);
  }, [tasks, settings.weights]);

  // Real-time reminders based on actual task deadlines
  const notifications = useMemo(() => {
    return generateNotifications(tasks);
  }, [tasks]);

  // Initial chime sound if enabled and urgent tasks exist
  useEffect(() => {
    if (!settings.soundAlertsEnabled) return undefined;
    const urgentCount = notifications.filter(n => n.severity === 'critical' || n.severity === 'warning').length;
    if (urgentCount === 0) return undefined;
    // Browsers only allow sound after a user gesture, so chime once on the first tap or key press
    const chime = () => playNotificationSound();
    window.addEventListener('pointerdown', chime, { once: true });
    window.addEventListener('keydown', chime, { once: true });
    return () => {
      window.removeEventListener('pointerdown', chime);
      window.removeEventListener('keydown', chime);
    };
  }, []); // Run on initial launch

  // Authentication Session Handlers
  const handleAuthSuccess = (user) => {
    const cachedTasks = storageService.getTasks(user.id);
    cloudReadyRef.current = false;
    localDirtyRef.current = false;
    baselineTasksRef.current = cachedTasks;
    setCurrentUser(user);
    setTasks(cachedTasks);
    setActiveTab('dashboard');
    showToast(`Welcome back, ${user.name}!`, 'success');
    loadFromCloud(user);
  };

  const handleLogout = () => {
    if (currentUser) cloudSync.forget(currentUser.id);
    clearRetry();
    cloudReadyRef.current = false;
    localDirtyRef.current = false;
    setSyncStatus(isCloudEnabled ? 'loading' : 'local');
    authService.logout();
    setCurrentUser(null);
    showToast('Logged out of session', 'info');
  };

  // Task Actions
  const handleOpenAddTask = (date = null) => {
    setTaskToEdit(null);
    // Only accept a date string (buttons may pass a click event)
    setNewTaskDate(typeof date === 'string' ? date : null);
    setIsTaskModalOpen(true);
  };

  const handleEditTask = (task) => {
    setTaskToEdit(task);
    setIsTaskModalOpen(true);
  };

  // Small in-place changes such as ticking a checklist item
  const handleUpdateTask = (id, updates) => {
    try {
      storageService.updateTask(id, updates, currentUser?.id);
      setTasks(storageService.getTasks(currentUser?.id));
    } catch (err) {
      showToast('Error updating task: ' + err.message, 'error');
    }
  };

  const handleSaveTask = (taskData) => {
    try {
      if (taskToEdit) {
        const wasDone = taskToEdit.status === 'completed';
        const latest = storageService.getTasks(currentUser?.id).find(t => t.id === taskToEdit.id);
        const timerUpdates = !wasDone && taskData.status === 'completed' && latest ? stopTimerUpdates(latest) : {};
        const updated = storageService.updateTask(taskToEdit.id, { ...taskData, ...timerUpdates }, currentUser?.id);
        if (!wasDone && updated.status === 'completed') spawnNextOccurrence(updated);
        setTasks(storageService.getTasks(currentUser?.id));
        showToast(`Task "${updated.title}" updated successfully`, 'success');
      } else {
        const created = storageService.createTask(taskData, currentUser?.id);
        setTasks(storageService.getTasks(currentUser?.id));
        showToast(`New task "${created.title}" added to queue`, 'success');
      }
    } catch (err) {
      showToast('Error saving task: ' + err.message, 'error');
    }
  };

  const handleDeleteTask = (id, title) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Delete Task?',
      message: `Are you sure you want to delete "${title}"? This action cannot be undone.`,
      confirmText: 'Delete Task',
      cancelText: 'Cancel',
      confirmVariant: 'danger',
      onConfirm: () => {
        storageService.deleteTask(id, currentUser?.id);
        setTasks(storageService.getTasks(currentUser?.id));
        showToast(`Task "${title}" removed`, 'info');
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));
      }
    });
  };

  // Completing a repeating task creates its next occurrence; the finished copy stops repeating
  const spawnNextOccurrence = (task) => {
    const next = buildNextOccurrence(task);
    if (!next) return null;
    storageService.updateTask(task.id, { recurrence: 'none' }, currentUser?.id);
    return storageService.createTask(next, currentUser?.id);
  };

  // One timer at a time: starting a task's timer stops any other running timer
  const handleToggleTimer = (id) => {
    const all = storageService.getTasks(currentUser?.id);
    const task = all.find(t => t.id === id);
    if (!task) return;
    if (isTimerRunning(task)) {
      storageService.updateTask(id, stopTimerUpdates(task), currentUser?.id);
      showToast(`Timer stopped · ${formatMinutes(trackedMinutes(task))} tracked on "${task.title}"`, 'info');
    } else {
      all.filter(t => t.id !== id && isTimerRunning(t))
        .forEach(t => storageService.updateTask(t.id, stopTimerUpdates(t), currentUser?.id));
      storageService.updateTask(id, { ...startTimerUpdates(task), ...(task.status === 'pending' ? { status: 'in_progress' } : {}) }, currentUser?.id);
      showToast(`Timer started for "${task.title}"`, 'info');
    }
    setTasks(storageService.getTasks(currentUser?.id));
  };

  const handleToggleComplete = (id) => {
    // Completing a task stops its timer and keeps the tracked time
    const current = storageService.getTasks(currentUser?.id).find(t => t.id === id);
    if (current && current.status !== 'completed' && isTimerRunning(current)) {
      storageService.updateTask(id, stopTimerUpdates(current), currentUser?.id);
    }
    const updated = storageService.toggleComplete(id, currentUser?.id);
    if (updated) {
      const isDone = updated.status === 'completed';
      const next = isDone ? spawnNextOccurrence(updated) : null;
      setTasks(storageService.getTasks(currentUser?.id));
      showToast(
        isDone
          ? `✓ Completed: "${updated.title}"${next ? ` · next one due ${formatDeadline(next.deadlineDate, next.deadlineTime)}` : ''}`
          : `Reopened: "${updated.title}"`,
        isDone ? 'success' : 'info'
      );
      if (isDone && settings.soundAlertsEnabled) {
        playNotificationSound();
      }
    }
  };

  // Prioritization Settings Updates
  const handleUpdateWeights = (newWeights, presetKey = 'custom') => {
    const updatedSettings = storageService.saveSettings({
      weights: newWeights,
      weightPreset: presetKey
    });
    setSettings(updatedSettings);
    showToast(`Prioritization model updated: ${presetKey.replace('_', ' ').toUpperCase()}`, 'info');
  };

  // Backup & Restore
  const handleExportBackup = () => {
    const jsonStr = storageService.exportBackup(currentUser?.id);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `PriorityFirst2_Backup_${dateKey(new Date())}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Exported PriorityFirst² backup file', 'success');
  };

  const handleImportBackup = (jsonString) => {
    try {
      const imported = storageService.importBackup(jsonString, currentUser?.id);
      setTasks(imported);
      setSettings(storageService.getSettings());
      showToast(`Successfully imported ${imported.length} tasks`, 'success');
    } catch (err) {
      showToast('Import failed: ' + err.message, 'error');
      throw err;
    }
  };

  const handleResetSampleData = () => {
    setConfirmDialog({
      isOpen: true,
      title: 'Load Sample Tasks?',
      message: 'Reset current tasks and load a sample set covering work, studies, home, health, and social life? Any unsaved custom tasks might be overwritten or supplemented.',
      confirmText: 'Load Samples',
      cancelText: 'Cancel',
      confirmVariant: 'primary',
      onConfirm: () => {
        const samples = storageService.loadSampleData(currentUser?.id);
        setTasks(samples);
        showToast('Loaded sample tasks', 'success');
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));
      }
    });
  };

  const handleClearAllTasks = () => {
    const cleared = storageService.clearAllTasks(currentUser?.id);
    setTasks(cleared);
    showToast('All tasks cleared', 'info');
  };

  return (
    <div className="app-wrapper">
      {/* Top Navbar */}
      <Navbar 
        activeTab={activeTab}
        setActiveTab={(tab) => handleNavigateWithFilter(tab, 'all')}
        onOpenProfile={openProfile}
        onOpenSettings={openSettings}
        notifications={notifications}
        tasksCount={tasks.length}
        currentUser={currentUser}
        syncStatus={syncStatus}
        onLogout={handleLogout}
      />

      {/* Main Content Area */}
      <main className="main-content">
        {!currentUser ? (
          /* Unauthenticated Gate: Login & Registration */
          <AuthView
            onAuthSuccess={handleAuthSuccess}
            recoveryMode={isPasswordRecovery}
            onRecoveryDone={() => setIsPasswordRecovery(false)}
          />
        ) : (
          /* Protected App Features */
          <>
            {activeTab === 'dashboard' && (
              <Dashboard 
                tasks={tasks}
                rankedTasks={rankedTasks}
                onOpenAddTask={handleOpenAddTask}
                onEditTask={handleEditTask}
                onToggleComplete={handleToggleComplete}
                onNavigateTab={handleNavigateWithFilter}
              />
            )}

            {activeTab === 'tasks' && (
              <TaskManager 
                tasks={tasks}
                rankedTasks={rankedTasks}
                initialStatusFilter={taskManagerFilter}
                onOpenAddTask={handleOpenAddTask}
                onEditTask={handleEditTask}
                onDeleteTask={handleDeleteTask}
                onToggleComplete={handleToggleComplete}
                onUpdateTask={handleUpdateTask}
                onToggleTimer={handleToggleTimer}
              />
            )}

            {activeTab === 'plan' && (
              <PlanMyDay
                rankedTasks={rankedTasks}
                settings={settings}
                onToggleComplete={handleToggleComplete}
                onToggleTimer={handleToggleTimer}
                onEditTask={handleEditTask}
                onOpenAddTask={handleOpenAddTask}
                onOpenSettings={() => openSettings('general')}
              />
            )}

            {activeTab === 'prioritizer' && (
              <PrioritizerView 
                rankedTasks={rankedTasks}
                activeWeights={settings.weights || DEFAULT_WEIGHTS}
                weightPreset={settings.weightPreset || 'balanced'}
                onUpdateWeights={handleUpdateWeights}
                onToggleComplete={handleToggleComplete}
                onEditTask={handleEditTask}
              />
            )}

            {activeTab === 'schedule' && (
              <ScheduleCalendar 
                tasks={tasks}
                onOpenAddTask={handleOpenAddTask}
                onEditTask={handleEditTask}
                onToggleComplete={handleToggleComplete}
              />
            )}

            {activeTab === 'analytics' && (
              <AnalyticsView 
                tasks={tasks}
              />
            )}
          </>
        )}
      </main>

      {/* Task Creation & Edit Modal */}
      <TaskModal 
        isOpen={isTaskModalOpen}
        onClose={() => setIsTaskModalOpen(false)}
        onSave={handleSaveTask}
        onDelete={handleDeleteTask}
        taskToEdit={taskToEdit}
        initialDate={newTaskDate}
      />

      {/* My Profile: identity only */}
      <ProfilePanel
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
        currentUser={currentUser}
        onProfileUpdated={(user) => {
          setCurrentUser(user);
          showToast('Profile updated', 'success');
        }}
        onOpenSecurity={() => openSettings('security')}
      />

      {/* Settings: preferences, notifications, security, data */}
      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        initialSection={settingsSection}
        currentUser={currentUser}
        onAccountUpdated={(user) => {
          setCurrentUser(user);
          showToast('Account updated', 'success');
        }}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
        onResetSampleData={handleResetSampleData}
        onClearAllTasks={handleClearAllTasks}
        settings={settings}
        onUpdateSettings={(newSettings) => {
          const updated = storageService.saveSettings(newSettings);
          setSettings(updated);
        }}
        tasksCount={tasks.length}
      />

      {/* Global Confirmation Dialog */}
      <ConfirmModal 
        isOpen={confirmDialog.isOpen}
        title={confirmDialog.title}
        message={confirmDialog.message}
        confirmText={confirmDialog.confirmText}
        cancelText={confirmDialog.cancelText}
        confirmVariant={confirmDialog.confirmVariant}
        onConfirm={confirmDialog.onConfirm}
        onCancel={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}
      />

      {/* Transient Notification Toast */}
      {toast && (
        <div 
          className="app-toast"
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            zIndex: 9999,
            padding: '0.85rem 1.25rem',
            borderRadius: 'var(--radius-md)',
            background: toast.type === 'error' ? 'var(--danger)' : (toast.type === 'success' ? '#059669' : 'var(--bg-surface-elevated)'),
            color: '#ffffff',
            boxShadow: 'var(--shadow-modal)',
            border: '1px solid rgba(255,255,255,0.15)',
            fontSize: '0.875rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '0.6rem',
            animation: 'fadeIn 0.25s ease'
          }}
        >
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
