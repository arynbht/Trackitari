import { useState, useEffect, useCallback } from 'react';
import { Calendar as BigCalendar, dateFnsLocalizer, Views } from 'react-big-calendar';
import { format, parse, startOfWeek, getDay, addHours } from 'date-fns';
import { enUS } from 'date-fns/locale/en-US';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import { Plus, RefreshCw, Link2, Video, Users, X, ChevronDown, Play } from 'lucide-react';
import { meetings as meetingsApi, googleCalendar, clients as clientsApi, projects as projectsApi, timeEntries as timeEntriesApi } from '../utils/api.js';
import { todayISO, formatDate } from '../utils/formatters.js';
import Modal from '../components/ui/Modal.jsx';
import Breadcrumb from '../components/layout/Breadcrumb.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useSearchParams } from 'react-router-dom';

const localizer = dateFnsLocalizer({
  format,
  parse,
  startOfWeek: () => startOfWeek(new Date(), { weekStartsOn: 1 }),
  getDay,
  locales: { 'en-US': enUS },
});

function MeetingForm({ initial = {}, clients, onSave, onClose, googleConnected }) {
  const now = new Date();
  const roundedHour = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1);
  const fmt = (d) => {
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const [form, setForm] = useState({
    title: '', client_id: '', project_id: '', attendees: '', location: '', video_link: '', notes: '',
    push_to_google: false,
    ...initial,
    start_datetime: initial.start_datetime ? initial.start_datetime.slice(0, 16) : fmt(roundedHour),
    end_datetime: initial.end_datetime ? initial.end_datetime.slice(0, 16) : fmt(addHours(roundedHour, 1)),
  });
  const [clientProjects, setClientProjects] = useState([]);
  const inputCls = 'w-full px-2 py-1.5 text-sm border border-notion-border rounded-md bg-notion-bg text-notion-text focus:outline-none focus:border-notion-accent';

  useEffect(() => {
    if (form.client_id) {
      projectsApi.list({ client_id: form.client_id }).then(setClientProjects).catch(() => setClientProjects([]));
    } else setClientProjects([]);
  }, [form.client_id]);

  function set(k, v) { setForm(f => ({ ...f, [k]: v })); }

  return (
    <form onSubmit={e => { e.preventDefault(); onSave(form); }} className="space-y-3">
      <div>
        <label className="block text-xs text-notion-secondary mb-1">Title *</label>
        <input value={form.title} onChange={e => set('title', e.target.value)} required className={inputCls} placeholder="Team standup" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Start *</label>
          <input type="datetime-local" value={form.start_datetime} onChange={e => set('start_datetime', e.target.value)} required className={inputCls} />
        </div>
        <div>
          <label className="block text-xs text-notion-secondary mb-1">End *</label>
          <input type="datetime-local" value={form.end_datetime} onChange={e => set('end_datetime', e.target.value)} required className={inputCls} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Client</label>
          <select value={form.client_id} onChange={e => set('client_id', e.target.value)} className={inputCls}>
            <option value="">No client</option>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Project</label>
          <select value={form.project_id} onChange={e => set('project_id', e.target.value)} className={inputCls} disabled={clientProjects.length === 0}>
            <option value="">No project</option>
            {clientProjects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label className="block text-xs text-notion-secondary mb-1">Attendees (comma-separated emails)</label>
        <input value={form.attendees} onChange={e => set('attendees', e.target.value)} className={inputCls} placeholder="alice@example.com, bob@example.com" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Location</label>
          <input value={form.location} onChange={e => set('location', e.target.value)} className={inputCls} placeholder="Conference room / address" />
        </div>
        <div>
          <label className="block text-xs text-notion-secondary mb-1">Video link</label>
          <input value={form.video_link} onChange={e => set('video_link', e.target.value)} className={inputCls} placeholder="https://meet.google.com/..." />
        </div>
      </div>
      <div>
        <label className="block text-xs text-notion-secondary mb-1">Notes</label>
        <textarea value={form.notes} onChange={e => set('notes', e.target.value)} rows={2} className={inputCls + ' resize-none'} placeholder="Agenda, context…" />
      </div>
      {googleConnected && (
        <label className="flex items-center gap-2 text-sm text-notion-text cursor-pointer select-none">
          <input type="checkbox" checked={form.push_to_google} onChange={e => set('push_to_google', e.target.checked)} className="rounded" />
          Add to Google Calendar {!form.push_to_google ? '' : '(auto-creates Meet link)'}
        </label>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
        <button type="submit" className="btn-primary">Save</button>
      </div>
    </form>
  );
}

function MeetingDetail({ meeting, onClose, onConvert, onDelete }) {
  const duration = (() => {
    const ms = new Date(meeting.end_datetime) - new Date(meeting.start_datetime);
    const h = Math.floor(ms / 3600_000);
    const m = Math.floor((ms % 3600_000) / 60_000);
    return h > 0 ? `${h}h${m > 0 ? ` ${m}m` : ''}` : `${m}m`;
  })();

  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-start justify-between">
        <div>
          <p className="font-semibold text-notion-text text-base">{meeting.title}</p>
          {meeting.source === 'google' && (
            <span className="text-xs text-notion-secondary bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 rounded">Google Calendar</span>
          )}
        </div>
      </div>
      <div className="text-notion-secondary space-y-1">
        <p>📅 {new Date(meeting.start_datetime).toLocaleString()} · {duration}</p>
        {meeting.client_name && <p>🏢 {meeting.client_name}{meeting.project_name ? ` / ${meeting.project_name}` : ''}</p>}
        {meeting.location && <p>📍 {meeting.location}</p>}
        {meeting.video_link && (
          <p><a href={meeting.video_link} target="_blank" rel="noopener noreferrer" className="text-notion-accent hover:underline inline-flex items-center gap-1"><Video size={12} /> Join video call</a></p>
        )}
        {meeting.attendees && <p><Users size={12} className="inline mr-1" />{meeting.attendees}</p>}
        {meeting.notes && <p className="mt-2 text-notion-text whitespace-pre-wrap">{meeting.notes}</p>}
      </div>
      <div className="flex gap-2 pt-2 border-t border-notion-border">
        <button onClick={() => onConvert(meeting)} className="btn-ghost text-xs inline-flex items-center gap-1"><Play size={12} /> Convert to time entry</button>
        <button onClick={() => onDelete(meeting.id)} className="btn-ghost text-xs text-red-500 hover:text-red-600 ml-auto">Delete</button>
      </div>
    </div>
  );
}

export default function CalendarPage() {
  const [meetingsList, setMeetingsList] = useState([]);
  const [timeEntryList, setTimeEntryList] = useState([]);
  const [clients, setClients] = useState([]);
  const [view, setView] = useState(Views.MONTH);
  const [date, setDate] = useState(new Date());
  const [showTimeEntries, setShowTimeEntries] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editingMeeting, setEditingMeeting] = useState(null);
  const [detailMeeting, setDetailMeeting] = useState(null);
  const [slotInfo, setSlotInfo] = useState(null);
  const [googleStatus, setGoogleStatus] = useState({ connected: false });
  const [syncing, setSyncing] = useState(false);
  const toast = useToast();
  const { auth } = useAuth();
  const isViewer = auth?.role === 'viewer';
  const [searchParams] = useSearchParams();

  useEffect(() => {
    if (searchParams.get('google_connected') === '1') toast('Google Calendar connected!');
    if (searchParams.get('google_error')) toast(`Google error: ${searchParams.get('google_error')}`, 'error');
  }, []);

  async function load() {
    const [mts, cls] = await Promise.all([meetingsApi.list(), clientsApi.list()]);
    setMeetingsList(mts);
    setClients(cls);
    if (!isViewer) {
      googleCalendar.status().then(setGoogleStatus).catch(() => {});
    }
  }

  async function loadTimeEntries() {
    if (!showTimeEntries) return;
    timeEntriesApi.list({}).then(res => setTimeEntryList(res.entries || [])).catch(() => {});
  }

  useEffect(() => { load(); }, []);
  useEffect(() => { loadTimeEntries(); }, [showTimeEntries]);

  // Build calendar events from meetings + optionally time entries
  const calendarEvents = [
    ...meetingsList.map(m => ({
      id: `m-${m.id}`,
      _raw: m,
      _type: 'meeting',
      title: m.title,
      start: new Date(m.start_datetime),
      end: new Date(m.end_datetime),
      resource: m,
    })),
    ...(showTimeEntries ? timeEntryList.map(e => ({
      id: `te-${e.id}`,
      _raw: e,
      _type: 'time_entry',
      title: `⏱ ${e.task || e.project || 'Work'} (${e.hours}h)`,
      start: new Date(e.date),
      end: new Date(e.date),
      allDay: true,
      resource: e,
    })) : []),
  ];

  function eventStyleGetter(event) {
    if (event._type === 'time_entry') {
      return { style: { backgroundColor: '#10b981', color: '#ffffff', border: 'none', borderRadius: '8px', fontSize: '11px', fontWeight: '600' } };
    }
    const isGoogle = event._raw?.source === 'google';
    return {
      style: {
        backgroundColor: isGoogle ? '#2563eb' : 'var(--color-accent, #a34305)',
        color: '#ffffff',
        border: 'none',
        borderRadius: '8px',
        fontSize: '12px',
        fontWeight: '600',
      },
    };
  }

  async function handleSave(formData) {
    try {
      const payload = {
        ...formData,
        client_id: formData.client_id ? Number(formData.client_id) : null,
        project_id: formData.project_id ? Number(formData.project_id) : null,
      };
      if (editingMeeting) {
        await meetingsApi.update(editingMeeting.id, payload);
        toast('Meeting updated');
      } else {
        await meetingsApi.create(payload);
        toast(formData.push_to_google ? 'Meeting created & added to Google Calendar' : 'Meeting created');
      }
      setShowModal(false);
      setEditingMeeting(null);
      setSlotInfo(null);
      load();
    } catch (err) { toast(err.error || 'Error saving meeting', 'error'); }
  }

  async function handleDelete(id) {
    if (!confirm('Delete this meeting?')) return;
    await meetingsApi.delete(id);
    toast('Meeting deleted');
    setDetailMeeting(null);
    load();
  }

  async function handleConvert(meeting) {
    try {
      await meetingsApi.convertToEntry(meeting.id);
      toast('Converted to time entry');
      setDetailMeeting(null);
    } catch (err) { toast(err.error || 'Error converting', 'error'); }
  }

  async function handleGoogleConnect() {
    try {
      const { url } = await googleCalendar.getAuthUrl();
      window.location.href = url;
    } catch (err) { toast(err.error || 'Google not configured', 'error'); }
  }

  async function handleGoogleDisconnect() {
    if (!confirm('Disconnect Google Calendar?')) return;
    await googleCalendar.disconnect();
    setGoogleStatus({ connected: false });
    toast('Google Calendar disconnected');
  }

  async function handleSync() {
    setSyncing(true);
    try {
      const result = await googleCalendar.sync();
      toast(`Synced: ${result.created} new, ${result.updated} updated`);
      load();
    } catch (err) {
      toast(err.error || 'Sync failed', 'error');
    } finally { setSyncing(false); }
  }

  function handleSelectSlot(slot) {
    if (isViewer) return;
    const pad = n => String(n).padStart(2, '0');
    const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const start = slot.start;
    const end = slot.end || addHours(slot.start, 1);
    setSlotInfo({ start_datetime: fmt(start), end_datetime: fmt(end) });
    setEditingMeeting(null);
    setShowModal(true);
  }

  return (
    <div>
      <Breadcrumb items={[{ label: 'Calendar' }]} />
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <h1 className="page-title">Calendar</h1>
        <div className="flex items-center gap-2 flex-wrap">
          <label className="flex items-center gap-1.5 text-xs text-notion-secondary cursor-pointer select-none">
            <input type="checkbox" checked={showTimeEntries} onChange={e => setShowTimeEntries(e.target.checked)} className="rounded" />
            Show time entries
          </label>

          {!isViewer && (
            <>
              {googleStatus.connected ? (
                <div className="flex items-center gap-2">
                  <button onClick={handleSync} disabled={syncing} className="btn-ghost text-xs inline-flex items-center gap-1">
                    <RefreshCw size={12} className={syncing ? 'animate-spin' : ''} /> {syncing ? 'Syncing…' : 'Sync Google'}
                  </button>
                  <button onClick={handleGoogleDisconnect} className="text-xs text-notion-secondary hover:text-red-500 inline-flex items-center gap-1">
                    <Link2 size={12} /> {googleStatus.google_email || 'Connected'}
                  </button>
                </div>
              ) : (
                <button onClick={handleGoogleConnect} className="btn-ghost text-xs inline-flex items-center gap-1">
                  <svg viewBox="0 0 24 24" width="12" height="12" className="mr-0.5"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
                  Connect Google Calendar
                </button>
              )}
              <button onClick={() => { setEditingMeeting(null); setSlotInfo(null); setShowModal(true); }} className="btn-primary">
                <Plus size={14} /> New meeting
              </button>
            </>
          )}
        </div>
      </div>

      <div className="border border-notion-border rounded-lg overflow-hidden bg-notion-bg" style={{ height: '72vh' }}>
        <BigCalendar
          localizer={localizer}
          events={calendarEvents}
          view={view}
          date={date}
          onView={setView}
          onNavigate={setDate}
          selectable={!isViewer}
          onSelectSlot={handleSelectSlot}
          onSelectEvent={event => {
            if (event._type === 'meeting') setDetailMeeting(event._raw);
          }}
          eventPropGetter={eventStyleGetter}
          popup
          style={{ height: '100%', fontFamily: 'inherit' }}
        />
      </div>

      {/* New/edit meeting modal */}
      <Modal open={showModal} onClose={() => { setShowModal(false); setEditingMeeting(null); setSlotInfo(null); }} title={editingMeeting ? 'Edit Meeting' : 'New Meeting'} size="lg">
        <MeetingForm
          initial={editingMeeting || slotInfo || {}}
          clients={clients}
          googleConnected={googleStatus.connected}
          onSave={handleSave}
          onClose={() => { setShowModal(false); setEditingMeeting(null); setSlotInfo(null); }}
        />
      </Modal>

      {/* Meeting detail modal */}
      <Modal open={!!detailMeeting} onClose={() => setDetailMeeting(null)} title="Meeting">
        {detailMeeting && (
          <MeetingDetail
            meeting={detailMeeting}
            onClose={() => setDetailMeeting(null)}
            onConvert={handleConvert}
            onDelete={handleDelete}
          />
        )}
      </Modal>
    </div>
  );
}
