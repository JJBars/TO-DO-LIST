import { FormEvent, useEffect, useMemo, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import "./App.css";

type Priority = "high" | "medium" | "low";
type Filter = "all" | "today" | "upcoming" | "completed";
type View = Filter | "weekly";
type Subtask = { id: number; title: string; completed: boolean };
type Task = { id: number; title: string; category: string; priority: Priority; dueDate: string; completed: boolean; subtasks: Subtask[] };
type WeeklyPlan = { weekStart: string; tasks: Task[] };

const seedTasks: Task[] = [
  { id: 1, title: "Revisar propuesta del proyecto", category: "Trabajo", priority: "high", dueDate: dateKey(new Date()), completed: false, subtasks: [] },
  { id: 2, title: "Comprar víveres", category: "Personal", priority: "medium", dueDate: dateKey(new Date()), completed: false, subtasks: [] },
  { id: 3, title: "Actualizar documentación", category: "Trabajo", priority: "low", dueDate: dateKey(addDays(new Date(), 1)), completed: true, subtasks: [] },
  { id: 4, title: "Sesión de entrenamiento", category: "Salud", priority: "medium", dueDate: dateKey(addDays(new Date(), 2)), completed: false, subtasks: [] },
];

function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getWeekStart(date: Date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return dateKey(monday);
}

function addDays(date: Date, days: number) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const paths: Record<string, React.ReactNode> = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    today: <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 10h18"/><path d="m8 15 2.2 2.2L16 12"/></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 10h18"/></>,
    check: <><circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/></>,
    plus: <path d="M12 5v14M5 12h14"/>,
    trash: <><path d="M3 6h18M8 6V3h8v3M19 6l-1 15H6L5 6"/><path d="M10 10v7M14 10v7"/></>,
    search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
    chevron: <path d="m9 18 6-6-6-6"/>,
    week: <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 10h18"/><path d="M8 14h2M14 14h2M8 17h2"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function App() {
  const [activeView, setActiveView] = useState<View>("all");
  const [filter, setFilter] = useState<Filter>("all");
  const [tasks, setTasks] = useState<Task[]>(() => {
    const saved = localStorage.getItem("todo-tasks");
    return saved ? (JSON.parse(saved) as Task[]).map((task) => ({ ...task, subtasks: task.subtasks ?? [] })) : seedTasks;
  });
  const [weeklyPlan, setWeeklyPlan] = useState<WeeklyPlan>(() => {
    const thisWeek = getWeekStart(new Date());
    const saved = localStorage.getItem("todo-weekly-plan");
    if (!saved) return { weekStart: thisWeek, tasks: [] };
    const plan = JSON.parse(saved) as WeeklyPlan;
    if (plan.weekStart !== thisWeek || !Array.isArray(plan.tasks)) return { weekStart: thisWeek, tasks: [] };
    return { ...plan, tasks: plan.tasks.map((task) => ({ ...task, subtasks: task.subtasks ?? [] })) };
  });
  const [search, setSearch] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Personal");
  const [priority, setPriority] = useState<Priority>("medium");
  const [dueDate, setDueDate] = useState(() => dateKey(new Date()));
  const [newSubtasks, setNewSubtasks] = useState("");
  const [expandedTasks, setExpandedTasks] = useState<number[]>([]);
  const [subtaskDrafts, setSubtaskDrafts] = useState<Record<number, string>>({});
  const [availableUpdate, setAvailableUpdate] = useState<Update | null>(null);
  const [updateStatus, setUpdateStatus] = useState<"idle" | "checking" | "current" | "available" | "downloading" | "error">("idle");
  const [updateError, setUpdateError] = useState("");
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);

  useEffect(() => localStorage.setItem("todo-tasks", JSON.stringify(tasks)), [tasks]);
  useEffect(() => localStorage.setItem("todo-weekly-plan", JSON.stringify(weeklyPlan)), [weeklyPlan]);
  useEffect(() => {
    const resetExpiredPlan = () => {
      const thisWeek = getWeekStart(new Date());
      setWeeklyPlan((current) => current.weekStart === thisWeek ? current : { weekStart: thisWeek, tasks: [] });
    };
    const intervalId = window.setInterval(resetExpiredPlan, 60_000);
    document.addEventListener("visibilitychange", resetExpiredPlan);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", resetExpiredPlan);
    };
  }, []);
  useEffect(() => {
    if (isTauri() && !import.meta.env.DEV) void checkForUpdates();
  }, []);
  const today = dateKey(new Date());
  const sourceTasks = activeView === "weekly" ? weeklyPlan.tasks : tasks;
  const updateCurrentTasks = (updater: (current: Task[]) => Task[]) => {
    if (activeView === "weekly") {
      setWeeklyPlan((current) => ({ ...current, tasks: updater(current.tasks) }));
    } else {
      setTasks(updater);
    }
  };

  const visibleTasks = useMemo(() => sourceTasks.filter((task) => {
    if (activeView !== "weekly" && filter === "today" && task.dueDate !== today) return false;
    if (activeView !== "weekly" && filter === "upcoming" && (task.dueDate <= today || task.completed)) return false;
    if (activeView !== "weekly" && filter === "completed" && !task.completed) return false;
    if (activeView !== "weekly" && filter !== "completed" && filter !== "all" && task.completed) return false;
    if (search && !task.title.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  }), [sourceTasks, activeView, filter, search, today]);

  const weeklyTasks = weeklyPlan.tasks;
  const weeklyCompletedCount = weeklyTasks.filter((task) => task.completed).length;
  const weeklyProgress = weeklyTasks.length ? Math.round((weeklyCompletedCount / weeklyTasks.length) * 100) : 0;
  const generalItems = tasks.flatMap((task) => [task, ...task.subtasks]);
  const generalCompletedCount = generalItems.filter((task) => task.completed).length;
  const generalProgress = generalItems.length ? Math.round((generalCompletedCount / generalItems.length) * 100) : 0;
  const regularPendingCount = tasks.filter((task) => !task.completed).length;
  const regularCompletedCount = tasks.filter((task) => task.completed).length;
  const weekStartDate = new Date(`${weeklyPlan.weekStart}T12:00:00`);
  const weekEndDate = addDays(weekStartDate, 6);
  const weekRange = `${weekStartDate.toLocaleDateString("es-ES", { day: "numeric", month: "short" })} – ${weekEndDate.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" })}`;
  const canUpdate = isTauri() && !import.meta.env.DEV;

  async function checkForUpdates() {
    if (updateStatus === "checking" || updateStatus === "downloading") return;
    setUpdateStatus("checking");
    setUpdateError("");
    setUpdateDismissed(false);
    try {
      if (availableUpdate) await availableUpdate.close();
      const update = await check({ timeout: 20_000 });
      setAvailableUpdate(update);
      setUpdateStatus(update ? "available" : "current");
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : String(error));
      setUpdateStatus("error");
    }
  }

  async function installUpdate() {
    if (!availableUpdate) return;
    setUpdateStatus("downloading");
    setDownloadProgress(0);
    setUpdateError("");
    let downloaded = 0;
    let contentLength: number | undefined;
    try {
      await availableUpdate.downloadAndInstall((event) => {
        if (event.event === "Started") {
          contentLength = event.data.contentLength;
          setDownloadProgress(contentLength ? 0 : null);
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          if (contentLength) setDownloadProgress(Math.min(100, Math.round((downloaded / contentLength) * 100)));
        }
      });
      await relaunch();
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : String(error));
      setUpdateStatus("error");
    }
  }

  function addTask(event: FormEvent) {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    const subtasks = newSubtasks.split("\n").map((item) => item.trim()).filter(Boolean)
      .map((subtask, index) => ({ id: Date.now() + index, title: subtask, completed: false }));
    updateCurrentTasks((current) => [...current, { id: Date.now(), title: cleanTitle, category, priority, dueDate, completed: false, subtasks }]);
    setTitle("");
    setNewSubtasks("");
  }

  function toggleTask(id: number) {
    updateCurrentTasks((current) => current.map((task) => task.id === id
      ? { ...task, completed: !task.completed, subtasks: task.subtasks.map((subtask) => ({ ...subtask, completed: !task.completed })) }
      : task));
  }

  function toggleSubtask(taskId: number, subtaskId: number) {
    updateCurrentTasks((current) => current.map((task) => {
      if (task.id !== taskId) return task;
      const subtasks = task.subtasks.map((subtask) => subtask.id === subtaskId ? { ...subtask, completed: !subtask.completed } : subtask);
      return { ...task, subtasks, completed: subtasks.length > 0 && subtasks.every((subtask) => subtask.completed) };
    }));
  }

  function addSubtask(taskId: number) {
    const cleanTitle = (subtaskDrafts[taskId] ?? "").trim();
    if (!cleanTitle) return;
    updateCurrentTasks((current) => current.map((task) => task.id === taskId
      ? { ...task, completed: false, subtasks: [...task.subtasks, { id: Date.now(), title: cleanTitle, completed: false }] }
      : task));
    setSubtaskDrafts((current) => ({ ...current, [taskId]: "" }));
  }

  function removeSubtask(taskId: number, subtaskId: number) {
    updateCurrentTasks((current) => current.map((task) => task.id === taskId
      ? { ...task, completed: false, subtasks: task.subtasks.filter((subtask) => subtask.id !== subtaskId) }
      : task));
  }

  function toggleExpanded(taskId: number) {
    setExpandedTasks((current) => current.includes(taskId) ? current.filter((id) => id !== taskId) : [...current, taskId]);
  }

  function removeTask(id: number) {
    updateCurrentTasks((current) => current.filter((task) => task.id !== id));
  }

  function formatDate(date: string) {
    if (date === today) return "Hoy";
    return new Date(`${date}T12:00:00`).toLocaleDateString("es-ES", { day: "numeric", month: "short" });
  }

  const navItems: { id: View; label: string; icon: string; count?: number }[] = [
    { id: "all", label: "Todas", icon: "grid", count: regularPendingCount },
    { id: "today", label: "Hoy", icon: "today" },
    { id: "upcoming", label: "Próximas", icon: "calendar" },
    { id: "completed", label: "Completadas", icon: "check", count: regularCompletedCount },
    { id: "weekly", label: "Mi semana", icon: "week", count: weeklyPlan.tasks.length },
  ];

  function selectView(view: View) {
    setActiveView(view);
    if (view !== "weekly") setFilter(view);
    setSearch("");
  }

  const headerTitle = activeView === "weekly" ? "Mi semana" : navItems.find((item) => item.id === activeView)?.label;
  const todayDate = new Date();

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><span/><span/></div><span>Dayly</span></div>
        <nav className="main-nav" aria-label="Filtros">
          {navItems.map((item) => (
            <button key={item.id} className={activeView === item.id ? "nav-item active" : "nav-item"} onClick={() => selectView(item.id)}>
              <Icon name={item.icon}/><span>{item.label}</span>{item.count !== undefined && <b>{item.count}</b>}
            </button>
          ))}
        </nav>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="search-box"><Icon name="search" size={16}/><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar tareas..."/></div>
          <button className="update-check-button" onClick={() => void checkForUpdates()} disabled={!canUpdate || updateStatus === "checking" || updateStatus === "downloading"}>
            {updateStatus === "checking" ? "Buscando..." : updateStatus === "downloading" ? "Instalando..." : updateStatus === "current" ? "App actualizada" : updateStatus === "available" ? "Actualización disponible" : "Buscar actualizaciones"}
          </button>
          <div className="date-chip"><span>{todayDate.toLocaleDateString("es-ES", { weekday: "long" })}</span><strong>{todayDate.toLocaleDateString("es-ES", { day: "numeric", month: "long" })}</strong></div>
          <button className="avatar" aria-label="Perfil">B</button>
        </header>

        <section className="content">
          <div className="page-heading">
            <div><p>{activeView === "weekly" ? weekRange : "Organiza tu día"}</p><h1>{headerTitle}</h1></div>
            <span className="task-total">{visibleTasks.length} tareas</span>
          </div>
          {activeView === "weekly" ? (
            <section className="weekly-progress-card" aria-label="Progreso de tareas semanales">
              <div className="weekly-progress-heading">
                <div><strong>Progreso de Mi Semana</strong><span>{weeklyCompletedCount} de {weeklyTasks.length} tareas semanales completadas</span></div>
                <b>{weeklyProgress}%</b>
              </div>
              <div className="weekly-progress-track"><div style={{ width: `${weeklyProgress}%` }}/></div>
            </section>
          ) : (
            <section className="general-progress-card" aria-label="Progreso general de tareas">
              <div className="general-progress-heading">
                <div><strong>Progreso general</strong><span>{generalCompletedCount} de {generalItems.length} tareas y subtareas completadas</span></div>
                <b>{generalProgress}%</b>
              </div>
              <div className="general-progress-track"><div style={{ width: `${generalProgress}%` }}/></div>
            </section>
          )}
          {updateStatus === "available" && availableUpdate && !updateDismissed && (
            <section className="update-notice" aria-live="polite">
              <div className="update-notice-copy">
                <strong>Nueva versión disponible: {availableUpdate.version}</strong>
                <p>{availableUpdate.body || "Actualiza Dayly para obtener la última versión."}</p>
              </div>
              <div className="update-actions">
                <button className="install-update-button" onClick={() => void installUpdate()}>Instalar y reiniciar</button>
                <button className="dismiss-update-button" onClick={() => setUpdateDismissed(true)}>Más tarde</button>
              </div>
            </section>
          )}
          {updateStatus === "downloading" && (
            <div className="update-feedback" role="status">Descargando actualización{downloadProgress === null ? "..." : `: ${downloadProgress}%`}</div>
          )}
          {updateStatus === "current" && <div className="update-feedback" role="status">Dayly está actualizado.</div>}
          {updateStatus === "error" && <div className="update-feedback update-error" role="alert">No se pudo verificar o instalar la actualización: {updateError}</div>}
          {!canUpdate && <div className="update-feedback">La actualización estará disponible en la aplicación instalada.</div>}
          <form className="add-task" onSubmit={addTask}>
            <div className="task-form-row">
              <button className="add-button" type="submit" aria-label={activeView === "weekly" ? "Añadir tarea semanal" : "Añadir tarea"}><Icon name="plus" size={20}/></button>
              <input className="task-input" value={title} onChange={(event) => setTitle(event.target.value)} placeholder={activeView === "weekly" ? "Añadir una tarea para esta semana..." : "Añadir una nueva tarea..."}/>
              <select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Categoría"><option>Personal</option><option>Trabajo</option><option>Salud</option></select>
              <select value={priority} onChange={(event) => setPriority(event.target.value as Priority)} aria-label="Prioridad"><option value="high">Alta</option><option value="medium">Media</option><option value="low">Baja</option></select>
              <input className="date-input" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} aria-label="Fecha"/>
            </div>
            <label className="subtask-entry">
              <span>Subtareas opcionales <small>(una por línea)</small></span>
              <textarea value={newSubtasks} onChange={(event) => setNewSubtasks(event.target.value)} placeholder={"Ejemplo:\nPreparar materiales\nRevisar detalles"} rows={2}/>
            </label>
          </form>

          <div className="task-list">
            {visibleTasks.map((task) => (
              <article className={task.completed ? "task-card completed" : "task-card"} key={task.id}>
                <button className="check-button" onClick={() => toggleTask(task.id)} aria-label={task.completed ? "Marcar como pendiente" : "Marcar como completada"}>{task.completed && <Icon name="check" size={16}/>}</button>
                <div className="task-info">
                  <h2>{task.title}</h2>
                  <div className="task-meta">
                    <span className={`category-dot ${task.category.toLowerCase()}`}>{task.category}</span>
                    <span className={`priority ${task.priority}`}>{task.priority === "high" ? "Alta" : task.priority === "medium" ? "Media" : "Baja"}</span>
                    <button className="subtask-action" onClick={() => toggleExpanded(task.id)} aria-expanded={expandedTasks.includes(task.id)}>
                      <Icon name="plus" size={13}/>{task.subtasks.length ? `${task.subtasks.length} subtareas` : "Subtarea"}
                    </button>
                  </div>
                </div>
                <time>{formatDate(task.dueDate)}</time>
                <button className="delete-button" onClick={() => removeTask(task.id)} aria-label="Eliminar tarea"><Icon name="trash" size={17}/></button>
                {expandedTasks.includes(task.id) && (
                  <div className="subtask-panel">
                    {task.subtasks.map((subtask) => (
                      <div className={subtask.completed ? "subtask-row completed" : "subtask-row"} key={subtask.id}>
                        <button className="check-button" onClick={() => toggleSubtask(task.id, subtask.id)} aria-label={subtask.completed ? "Marcar subtarea como pendiente" : "Completar subtarea"}>{subtask.completed && <Icon name="check" size={14}/>}</button>
                        <span>{subtask.title}</span>
                        <button className="subtask-delete" onClick={() => removeSubtask(task.id, subtask.id)} aria-label="Eliminar subtarea"><Icon name="trash" size={14}/></button>
                      </div>
                    ))}
                    <form className="subtask-add" onSubmit={(event) => { event.preventDefault(); addSubtask(task.id); }}>
                      <input value={subtaskDrafts[task.id] ?? ""} onChange={(event) => setSubtaskDrafts((current) => ({ ...current, [task.id]: event.target.value }))} placeholder="Escribe una subtarea..."/>
                      <button type="submit" aria-label="Guardar subtarea"><Icon name="plus" size={16}/></button>
                    </form>
                  </div>
                )}
              </article>
            ))}
            {visibleTasks.length === 0 && <div className="empty-state"><div><Icon name="check" size={28}/></div><h2>{activeView === "weekly" ? "Aún no hay tareas para esta semana" : "No hay tareas aquí"}</h2><p>{activeView === "weekly" ? "Añade tareas para organizar tu semana; se reiniciarán el próximo lunes." : "Todo está tranquilo por el momento."}</p></div>}
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
