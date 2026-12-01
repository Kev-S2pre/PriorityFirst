import { useEscapeKey } from '../hooks/useEscapeKey';
import React, { useState, useEffect } from 'react';
import { X, CheckCircle2, Trash2, Plus } from 'lucide-react';
import { RECURRENCE_OPTIONS, normalizeRecurrence } from '../services/recurrence.js';
import { TASK_CATEGORIES, DEFAULT_CATEGORY, normalizeCategory, durationFromTimes, formatDuration, formatTime } from '../data/taskOptions.js';
import ConfirmModal from './ConfirmModal.jsx';
import { validateTaskTitle, validateLongText, LIMITS } from '../services/validation.js';

export default function TaskModal({
  isOpen,
  onClose,
  onSave,
  onDelete,
  taskToEdit = null,
  initialDate = null
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(DEFAULT_CATEGORY);
  const [deadlineDate, setDeadlineDate] = useState('');
  const [deadlineTime, setDeadlineTime] = useState('23:59');
  const [difficulty, setDifficulty] = useState(3);
  const [estimatedHours, setEstimatedHours] = useState(2.0);
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [reminderAt, setReminderAt] = useState('');
  const [importance, setImportance] = useState('Medium');
  const [status, setStatus] = useState('pending');
  const [notes, setNotes] = useState('');
  const [recurrence, setRecurrence] = useState('none');
  const [subtasks, setSubtasks] = useState([]);
  const [newSubtask, setNewSubtask] = useState('');
  const [errors, setErrors] = useState({});
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Initial state tracking to detect unsaved changes
  const [initialFormState, setInitialFormState] = useState(null);

  useEffect(() => {
    let initialValues;
    if (taskToEdit) {
      initialValues = {
        title: taskToEdit.title || '',
        description: taskToEdit.description || '',
        category: normalizeCategory(taskToEdit.category),
        deadlineDate: taskToEdit.deadlineDate || '',
        deadlineTime: taskToEdit.deadlineTime || '23:59',
        difficulty: Number(taskToEdit.difficulty) || 3,
        estimatedHours: Number(taskToEdit.estimatedHours) || 2.0,
        startTime: taskToEdit.startTime || taskToEdit.scheduledStartTime || '',
        endTime: taskToEdit.endTime || '',
        reminderAt: taskToEdit.reminderAt || '',
        importance: taskToEdit.importance || 'Medium',
        status: taskToEdit.status || 'pending',
        notes: taskToEdit.notes || '',
        recurrence: normalizeRecurrence(taskToEdit.recurrence),
        subtasks: (taskToEdit.subtasks || []).map(s => ({ ...s }))
      };
    } else {
      let defaultDate = '';
      if (initialDate) {
        defaultDate = initialDate;
      } else {
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        const yyyy = tomorrow.getFullYear();
        const mm = String(tomorrow.getMonth() + 1).padStart(2, '0');
        const dd = String(tomorrow.getDate()).padStart(2, '0');
        defaultDate = `${yyyy}-${mm}-${dd}`;
      }

      initialValues = {
        title: '',
        description: '',
        category: DEFAULT_CATEGORY,
        deadlineDate: defaultDate,
        deadlineTime: '23:59',
        difficulty: 3,
        estimatedHours: 2.0,
        startTime: '',
        endTime: '',
        reminderAt: '',
        importance: 'Medium',
        status: 'pending',
        notes: '',
        recurrence: 'none',
        subtasks: []
      };
    }

    setTitle(initialValues.title);
    setDescription(initialValues.description);
    setCategory(initialValues.category);
    setDeadlineDate(initialValues.deadlineDate);
    setDeadlineTime(initialValues.deadlineTime);
    setDifficulty(initialValues.difficulty);
    setEstimatedHours(initialValues.estimatedHours);
    setStartTime(initialValues.startTime);
    setEndTime(initialValues.endTime);
    setReminderAt(initialValues.reminderAt);
    setImportance(initialValues.importance);
    setStatus(initialValues.status);
    setNotes(initialValues.notes);
    setRecurrence(initialValues.recurrence);
    setSubtasks(initialValues.subtasks);
    setNewSubtask('');
    setInitialFormState(initialValues);
    setErrors({});
    setShowDiscardConfirm(false);
  }, [taskToEdit, isOpen, initialDate]);

  const hasUnsavedChanges = () => {
    if (!initialFormState) return false;
    return (
      title !== initialFormState.title ||
      description !== initialFormState.description ||
      category !== initialFormState.category ||
      deadlineDate !== initialFormState.deadlineDate ||
      deadlineTime !== initialFormState.deadlineTime ||
      Number(difficulty) !== Number(initialFormState.difficulty) ||
      Number(estimatedHours) !== Number(initialFormState.estimatedHours) ||
      startTime !== initialFormState.startTime ||
      endTime !== initialFormState.endTime ||
      reminderAt !== initialFormState.reminderAt ||
      importance !== initialFormState.importance ||
      status !== initialFormState.status ||
      notes !== initialFormState.notes ||
      recurrence !== initialFormState.recurrence ||
      newSubtask.trim() !== '' ||
      JSON.stringify(subtasks) !== JSON.stringify(initialFormState.subtasks)
    );
  };

  const handleRequestClose = () => {
    if (hasUnsavedChanges()) {
      setShowDiscardConfirm(true);
    } else {
      onClose();
    }
  };

  // Escape asks to close (with the unsaved-changes prompt); inner confirm dialogs handle their own Escape
  useEscapeKey(handleRequestClose, isOpen && !showDiscardConfirm && !showDeleteConfirm);

  if (!isOpen) return null;

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const validate = () => {
    const newErrors = {};
    const titleError = validateTaskTitle(title);
    if (titleError) newErrors.title = titleError;
    const descriptionError = validateLongText(description, 'Description', LIMITS.description, { multiline: false });
    if (descriptionError) newErrors.description = descriptionError;
    const notesError = validateLongText(notes, 'Notes', LIMITS.notes);
    if (notesError) newErrors.notes = notesError;
    if (!deadlineDate) {
      newErrors.deadlineDate = 'Deadline date is required.';
    } else {
      // Only block past deadlines on new tasks, or when an existing deadline is changed
      const deadlineChanged = !taskToEdit
        || deadlineDate !== initialFormState?.deadlineDate
        || deadlineTime !== initialFormState?.deadlineTime;
      if (deadlineChanged && new Date(`${deadlineDate}T${deadlineTime || '23:59'}`) < new Date()) {
        newErrors.deadlineDate = 'Deadline cannot be in the past. Pick today or a future date.';
      }
    }
    if (reminderAt && reminderAt !== initialFormState?.reminderAt && new Date(reminderAt) < new Date()) {
      newErrors.reminderAt = 'Reminder time cannot be in the past.';
    }
    const scheduledDuration = durationFromTimes(startTime, endTime);
    if ((startTime || endTime) && scheduledDuration === null) {
      newErrors.timeRange = 'Choose an end time later than the start time. Overnight scheduling is not supported.';
    }
    if (scheduledDuration === null && (!estimatedHours || Number(estimatedHours) <= 0)) {
      newErrors.estimatedHours = 'Estimated hours must be greater than 0.';
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const addSubtask = () => {
    const text = newSubtask.trim();
    if (!text || subtasks.length >= 20) return;
    setSubtasks([...subtasks, { id: `sub-${Date.now()}-${subtasks.length}`, text: text.slice(0, 120), done: false }]);
    setNewSubtask('');
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!validate()) return;
    // Keep a checklist item that was typed but not added yet
    const pending = newSubtask.trim();
    const finalSubtasks = pending && subtasks.length < 20
      ? [...subtasks, { id: `sub-${Date.now()}-${subtasks.length}`, text: pending.slice(0, 120), done: false }]
      : subtasks;

    onSave({
      title: title.trim(),
      description: description.trim(),
      category,
      deadlineDate,
      deadlineTime: deadlineTime || '23:59',
      difficulty: Number(difficulty),
      estimatedHours: durationFromTimes(startTime, endTime) ?? Number(estimatedHours),
      startTime: startTime || null,
      endTime: endTime || null,
      reminderAt: reminderAt || null,
      importance,
      status,
      notes: notes.trim(),
      recurrence,
      subtasks: finalSubtasks.filter(s => s.text.trim())
    });

    onClose();
  };

  return (
    <>
      <div className="modal-overlay" onClick={handleRequestClose} role="dialog" aria-modal="true">
        <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <h2 className="modal-title">
              {taskToEdit ? 'Edit Task' : 'Create New PriorityFirst² Task'}
            </h2>
            <button 
              className="action-icon-btn" 
              onClick={handleRequestClose}
              aria-label="Close modal"
            >
              <X size={18} />
            </button>
          </div>

          <form id="task-form" onSubmit={handleSubmit}>
          <div className="modal-body">
            {/* Title */}
            <div className="form-group">
              <label className="form-label" htmlFor="task-title-input">
                Task Title <span style={{ color: 'var(--danger)' }}>*</span>
              </label>
              <input 
                id="task-title-input"
                type="text"
                className="form-input"
                placeholder="e.g. Finish quarterly report, Pay electricity bill, Gym session"
                value={title}
                maxLength={120}
                onChange={(e) => setTitle(e.target.value)}
                autoFocus
              />
              {errors.title && <span className="form-error">{errors.title}</span>}
            </div>

            {/* Description */}
            <div className="form-group">
              <label className="form-label" htmlFor="task-desc-input">
                Description (Optional)
              </label>
              <input 
                id="task-desc-input"
                type="text"
                className="form-input"
                placeholder="A short summary of what needs to be done..."
                value={description}
                maxLength={500}
                onChange={(e) => setDescription(e.target.value)}
              />
              {errors.description && <span className="form-error">{errors.description}</span>}
            </div>

            {/* Category & Status */}
            <div className="form-row-2">
              <div className="form-group">
                <label className="form-label" htmlFor="task-category-select">
                  Category <span style={{ color: 'var(--danger)' }}>*</span>
                </label>
                <select 
                  id="task-category-select"
                  className="form-select"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {TASK_CATEGORIES.map(option => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="task-status-select">
                  Task Status
                </label>
                <select 
                  id="task-status-select"
                  className="form-select"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="pending">Pending</option>
                  <option value="in_progress">In Progress</option>
                  <option value="completed">Completed</option>
                </select>
              </div>
            </div>

            {/* Deadline Date & Due Time */}
            <div className="form-row-2">
              <div className="form-group">
                <label className="form-label" htmlFor="task-date-input">
                  Deadline Date <span style={{ color: 'var(--danger)' }}>*</span>
                </label>
                <input 
                  id="task-date-input"
                  type="date"
                  className="form-input"
                  min={taskToEdit && deadlineDate && deadlineDate < todayStr ? undefined : todayStr}
                  value={deadlineDate}
                  onChange={(e) => setDeadlineDate(e.target.value)}
                />
                {errors.deadlineDate && <span className="form-error">{errors.deadlineDate}</span>}
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="task-time-input">
                  Due Time (24h)
                </label>
                <input 
                  id="task-time-input"
                  type="time"
                  className="form-input"
                  value={deadlineTime}
                  onChange={(e) => setDeadlineTime(e.target.value)}
                />
              </div>
            </div>

            {/* Scheduled time range */}
            <div className="form-row-2">
              <div className="form-group">
                <label className="form-label" htmlFor="task-start-time-input">Scheduled Start Time (Optional)</label>
                <input
                  id="task-start-time-input"
                  type="time"
                  className="form-input"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="task-end-time-input">Scheduled End Time (Optional)</label>
                <input
                  id="task-end-time-input"
                  type="time"
                  className="form-input"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
              {(startTime || endTime) && (
                <div className="time-range-summary" role="status">
                  {durationFromTimes(startTime, endTime) !== null
                    ? <>Estimated time: {formatTime(startTime)} – {formatTime(endTime)} · Duration: {formatDuration(durationFromTimes(startTime, endTime))}</>
                    : 'Add both times, with the end time after the start time.'}
                </div>
              )}
              {errors.timeRange && <span className="form-error">{errors.timeRange}</span>}
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="task-reminder-input">Reminder time (optional)</label>
              <input
                id="task-reminder-input"
                type="datetime-local"
                className="form-input"
                min={`${todayStr}T00:00`}
                value={reminderAt}
                onChange={(e) => setReminderAt(e.target.value)}
              />
              {errors.reminderAt && <span className="form-error">{errors.reminderAt}</span>}
              <span className="form-hint">If blank, PriorityFirst² reminds you at the deadline. Desktop permissions are required.</span>
            </div>

            {/* Difficulty, Estimated Hours, Importance */}
            <div className="form-row-3">
              <div className="form-group">
                <label className="form-label" htmlFor="task-difficulty-select">
                  Difficulty
                </label>
                <select 
                  id="task-difficulty-select"
                  className="form-select"
                  value={difficulty}
                  onChange={(e) => setDifficulty(Number(e.target.value))}
                >
                  <option value={1}>1 - Very Easy</option>
                  <option value={2}>2 - Easy</option>
                  <option value={3}>3 - Moderate</option>
                  <option value={4}>4 - Difficult</option>
                  <option value={5}>5 - Challenging</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="task-hours-input">
                  Est. Hours {!(startTime && endTime) && <span style={{ color: 'var(--danger)' }}>*</span>}
                </label>
                <input 
                  id="task-hours-input"
                  type="number"
                  min="0.1"
                  step="0.1"
                  className="form-input"
                  value={durationFromTimes(startTime, endTime) ?? estimatedHours}
                  onChange={(e) => setEstimatedHours(e.target.value)}
                  disabled={durationFromTimes(startTime, endTime) !== null}
                />
                {errors.estimatedHours && <span className="form-error">{errors.estimatedHours}</span>}
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="task-importance-select">
                  Importance
                </label>
                <select 
                  id="task-importance-select"
                  className="form-select"
                  value={importance}
                  onChange={(e) => setImportance(e.target.value)}
                >
                  <option value="Critical">Critical</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </div>
            </div>

            {/* Repeat */}
            <div className="form-group">
              <label className="form-label" htmlFor="task-recurrence-select">Repeats</label>
              <select
                id="task-recurrence-select"
                className="form-select"
                value={recurrence}
                onChange={(e) => setRecurrence(e.target.value)}
              >
                {RECURRENCE_OPTIONS.map(option => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
              {recurrence !== 'none' && (
                <span className="form-hint">When you complete it, the next one is created automatically with a new deadline.</span>
              )}
            </div>

            {/* Checklist */}
            <div className="form-group">
              <label className="form-label" htmlFor="task-subtask-input">
                Checklist (Optional){subtasks.length > 0 && ` · ${subtasks.filter(s => s.done).length}/${subtasks.length} done`}
              </label>
              {subtasks.length > 0 && (
                <ul className="subtask-list">
                  {subtasks.map((s, i) => (
                    <li key={s.id} className={`subtask-item ${s.done ? 'done' : ''}`}>
                      <input
                        type="checkbox"
                        checked={s.done}
                        onChange={() => setSubtasks(subtasks.map((x, j) => (j === i ? { ...x, done: !x.done } : x)))}
                        aria-label={`Mark "${s.text}" done`}
                      />
                      <input
                        type="text"
                        className="form-input"
                        value={s.text}
                        maxLength={120}
                        onChange={(e) => setSubtasks(subtasks.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
                        aria-label={`Checklist item ${i + 1}`}
                      />
                      <button
                        type="button"
                        className="action-icon-btn"
                        onClick={() => setSubtasks(subtasks.filter((_, j) => j !== i))}
                        aria-label={`Remove "${s.text}"`}
                      >
                        <X size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {subtasks.length < 20 && (
                <div className="subtask-add">
                  <input
                    id="task-subtask-input"
                    type="text"
                    className="form-input"
                    placeholder="Add a step, then press Enter"
                    value={newSubtask}
                    maxLength={120}
                    onChange={(e) => setNewSubtask(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSubtask(); } }}
                  />
                  <button type="button" className="btn-secondary" onClick={addSubtask} disabled={!newSubtask.trim()}>
                    <Plus size={15} />
                    <span>Add</span>
                  </button>
                </div>
              )}
            </div>

            {/* Optional Notes */}
            <div className="form-group">
              <label className="form-label" htmlFor="task-notes-input">
                Optional Notes & References
              </label>
              <textarea 
                id="task-notes-input"
                className="form-textarea"
                rows={3}
                placeholder="Links, contacts, addresses, or anything you want to remember..."
                value={notes}
                maxLength={2000}
                onChange={(e) => setNotes(e.target.value)}
              />
              {errors.notes && <span className="form-error">{errors.notes}</span>}
            </div>
          </div>

          <div className="modal-footer">
            {/* Delete button - only show when editing an existing task */}
            {taskToEdit && onDelete && (
              <button
                type="button"
                className="btn-secondary"
                style={{ color: 'var(--danger)', borderColor: 'var(--danger-border)', marginRight: 'auto' }}
                onClick={() => setShowDeleteConfirm(true)}
                id="btn-delete-task"
                aria-label="Delete this task"
              >
                <Trash2 size={15} />
                <span>Delete</span>
              </button>
            )}
            <button 
              type="button" 
              className="btn-secondary" 
              onClick={handleRequestClose}
            >
              Cancel
            </button>
            <button 
              type="submit" 
              className="btn-primary"
              id="btn-submit-task"
            >
              <CheckCircle2 size={16} />
              <span>{taskToEdit ? 'Save Changes' : 'Create Task'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>

    <ConfirmModal 
      isOpen={showDiscardConfirm}
      title="Discard Unsaved Changes?"
      message="You have unsaved changes in this task. Are you sure you want to cancel and lose them?"
      confirmText="Discard Changes"
      cancelText="Keep Editing"
      confirmVariant="danger"
      onConfirm={() => {
        setShowDiscardConfirm(false);
        onClose();
      }}
      onCancel={() => setShowDiscardConfirm(false)}
    />

    <ConfirmModal 
      isOpen={showDeleteConfirm}
      title="Delete Task?"
      message={`Are you sure you want to permanently delete "${taskToEdit?.title}"? This action cannot be undone.`}
      confirmText="Delete Task"
      cancelText="Cancel"
      confirmVariant="danger"
      onConfirm={() => {
        setShowDeleteConfirm(false);
        if (onDelete && taskToEdit) {
          onDelete(taskToEdit.id, taskToEdit.title);
        }
        onClose();
      }}
      onCancel={() => setShowDeleteConfirm(false)}
    />
  </>
  );
}
