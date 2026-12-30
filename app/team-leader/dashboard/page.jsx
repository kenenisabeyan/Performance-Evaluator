'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Search, X, AlertCircle, ClipboardList, ChevronLeft, ChevronRight } from 'lucide-react';

const STATUS_BADGES = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  in_progress: 'bg-blue-50 text-blue-800 border-blue-200',
  completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  cancelled: 'bg-gray-100 text-gray-700 border-gray-200',
};

export default function Page() {
  const router = useRouter();

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [page, setPage] = useState(1);

  const [tasks, setTasks] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 8,
    total: 0,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
  });
  const [loadingTasks, setLoadingTasks] = useState(true);
  const [tasksError, setTasksError] = useState('');

  // Debounce typing into search box so API queries stay smooth without losing instant Enter/Clear
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = searchInput.trim();
      setAppliedSearch((prev) => {
        if (prev !== next) {
          setPage(1);
        }
        return next;
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchScopedTasks = useCallback(async ({ signal } = {}) => {
    setLoadingTasks(true);
    setTasksError('');
    try {
      const params = new URLSearchParams({
        paginated: 'true',
        page: String(page),
        limit: '8',
      });
      if (appliedSearch) params.set('search', appliedSearch);
      if (statusFilter) params.set('status', statusFilter);
      if (categoryFilter) params.set('category', categoryFilter);

      const res = await fetch(`/api/tasks?${params.toString()}`, { signal });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to load team tasks');
      }

      setTasks(Array.isArray(data.items) ? data.items : []);
      if (data.pagination) {
        setPagination(data.pagination);
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setTasks([]);
      setTasksError(err?.message || 'Unable to load team tasks');
    } finally {
      if (!signal?.aborted) {
        setLoadingTasks(false);
      }
    }
  }, [appliedSearch, statusFilter, categoryFilter, page]);

  useEffect(() => {
    const controller = new AbortController();
    fetchScopedTasks({ signal: controller.signal });
    return () => controller.abort();
  }, [fetchScopedTasks]);

  const handleTaskChange = (e) => {
    const value = e.target.value;
    if (value === '70') {
      router.push('/team-leader/leader-taskform1');
    } else if (value === '10') {
      router.push('/team-leader/leader-taskform2');
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setAppliedSearch('');
    setPage(1);
  };

  const handleClearAllFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setStatusFilter('');
    setCategoryFilter('');
    setPage(1);
  };

  const hasActiveFilter = Boolean(appliedSearch || statusFilter || categoryFilter);

  return (
    <div className="w-full max-w-5xl mx-auto space-y-10 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2">
        <h1 className="text-2xl font-extrabold text-gray-900">Team Leader Dashboard</h1>
        <span className="text-xs font-medium text-gray-600">Scoped Team Tasks &amp; Evaluation Actions</span>
      </div>

      {/* Search & Filter Bar */}
      <form
        onSubmit={handleSearchSubmit}
        role="search"
        aria-label="Search scoped team tasks"
        className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm space-y-3"
      >
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <label htmlFor="team-leader-task-search" className="sr-only">
              Search tasks
            </label>
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
              <Search className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            </div>
            <input
              id="team-leader-task-search"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && searchInput) {
                  e.preventDefault();
                  handleClearSearch();
                }
              }}
              placeholder="Search tasks by title, description, criteria, or assignee..."
              className="w-full py-2.5 pl-10 pr-20 bg-white border border-gray-300 rounded-xl text-sm text-gray-900 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-[#4338ca] focus:border-[#4338ca]"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="Clear task search"
                onClick={handleClearSearch}
                className="absolute inset-y-1.5 right-2 px-2.5 inline-flex items-center gap-1 rounded-lg text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 focus:outline-none focus:ring-2 focus:ring-[#4338ca]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" /> Clear
              </button>
            )}
          </div>

          <div className="flex flex-wrap sm:flex-nowrap gap-2">
            <div>
              <label htmlFor="team-leader-task-status" className="sr-only">
                Filter by task status
              </label>
              <select
                id="team-leader-task-status"
                aria-label="Filter by task status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="py-2.5 px-3 bg-white border border-gray-300 rounded-xl text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#4338ca]"
              >
                <option value="">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>

            <div>
              <label htmlFor="team-leader-task-category" className="sr-only">
                Filter by task category
              </label>
              <select
                id="team-leader-task-category"
                aria-label="Filter by task category"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                className="py-2.5 px-3 bg-white border border-gray-300 rounded-xl text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#4338ca]"
              >
                <option value="">All Categories</option>
                <option value="self_evaluation">Self Evaluation</option>
                <option value="peer_evaluation">Peer Evaluation</option>
                <option value="other">Leader / Other</option>
              </select>
            </div>

            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-[#4338ca] hover:bg-[#3730a3] text-white text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-[#4338ca]"
            >
              Search
            </button>
          </div>
        </div>
      </form>

      {/* Navigation Tabs */}
      <nav aria-label="Team Leader Quick Views" className="flex justify-center">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-1.5 flex gap-4 w-full max-w-xl justify-between px-8 py-3">
          <Link href="/team-leader/overview" className="text-xs font-semibold text-gray-700 hover:text-[#4338ca] transition-colors">
            Overview
          </Link>
          <Link href="/team-leader/board" className="text-xs font-semibold text-gray-700 hover:text-[#4338ca] transition-colors">
            Board
          </Link>
          <Link href="/team-leader/calendar" className="text-xs font-semibold text-gray-700 hover:text-[#4338ca] transition-colors">
            Calendar
          </Link>
        </div>
      </nav>

      {/* Scoped Task Search Results */}
      <section aria-labelledby="team-tasks-heading" className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-3">
          <h2 id="team-tasks-heading" className="text-lg font-bold text-gray-900 flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-[#4338ca]" aria-hidden="true" />
            Assigned Team Tasks
          </h2>
          <p aria-live="polite" className="text-xs font-medium text-gray-600">
            {loadingTasks
              ? 'Loading team tasks...'
              : `Showing ${tasks.length} of ${pagination.total} scoped task${pagination.total === 1 ? '' : 's'}`}
          </p>
        </div>

        {tasksError && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{tasksError}</span>
          </div>
        )}

        {!loadingTasks && !tasksError && tasks.length === 0 && (
          <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-8 text-center space-y-3">
            <p className="text-sm font-medium text-gray-700">
              {appliedSearch
                ? `No tasks matched "${appliedSearch}".`
                : hasActiveFilter
                ? 'No tasks match the selected filters.'
                : 'No tasks have been created for your team yet.'}
            </p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={handleClearAllFilters}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white border border-gray-300 text-xs font-semibold text-gray-800 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-[#4338ca]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" /> Clear search &amp; filters
              </button>
            )}
          </div>
        )}

        {!tasksError && tasks.length > 0 && (
          <div className="divide-y divide-gray-100">
            {tasks.map((task) => {
              const assigneeName = task.assignedTo
                ? `${task.assignedTo.firstName || ''} ${task.assignedTo.lastName || ''}`.trim() || task.assignedTo.email
                : 'Unassigned';
              const badgeCls = STATUS_BADGES[task.status] || STATUS_BADGES.pending;
              return (
                <article
                  key={task._id}
                  data-testid="team-leader-task-item"
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-gray-900 break-words">{task.title}</h3>
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${badgeCls}`}>
                        {task.status}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-indigo-50 text-indigo-800 border border-indigo-100">
                        {task.category}
                      </span>
                    </div>
                    <p className="text-xs text-gray-600 line-clamp-2 break-words">{task.description}</p>
                    <p className="text-xs text-gray-500">
                      Assignee: <span className="font-medium text-gray-800">{assigneeName}</span>
                      {task.assignedTo?.employeeId ? ` (${task.assignedTo.employeeId})` : ''}
                      {Array.isArray(task.evaluationCriteria) && task.evaluationCriteria.length > 0
                        ? ` · ${task.evaluationCriteria.length} criteria`
                        : ''}
                    </p>
                  </div>
                  <div className="text-xs text-gray-600 shrink-0 sm:text-right">
                    <span className="block capitalize font-semibold text-gray-800">
                      Priority: {task.priority || 'medium'}
                    </span>
                    {task.dueDate && (
                      <span>Due: {new Date(task.dueDate).toLocaleDateString()}</span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {pagination.totalPages > 1 && (
          <div className="flex items-center justify-between pt-3 border-t border-gray-100 text-xs">
            <span className="text-gray-600">
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!pagination.hasPrev || loadingTasks}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-800 font-semibold disabled:opacity-50"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" /> Previous
              </button>
              <button
                type="button"
                disabled={!pagination.hasNext || loadingTasks}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-800 font-semibold disabled:opacity-50"
              >
                Next <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Main Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* Team Leader Tasks Evaluation Card */}
        <div className="bg-white rounded-[1.25rem] shadow-sm border border-gray-200 p-8 h-full flex flex-col">
          <h2 className="text-[1.35rem] font-bold text-gray-900 mb-6 pb-4 border-b border-gray-100">
            Team Leader Tasks Evaluation
          </h2>

          <div className="mt-2">
            <label htmlFor="leader-task-type-select" className="sr-only">
              Select Task type
            </label>
            <div className="relative">
              <select
                id="leader-task-type-select"
                aria-label="Select Task type"
                defaultValue=""
                onChange={handleTaskChange}
                className="w-full appearance-none bg-white border border-gray-300 rounded-lg py-3 px-4 pr-10 text-sm text-gray-800 focus:outline-none focus:border-[#4338ca] focus:ring-2 focus:ring-[#4338ca] transition-colors"
              >
                <option value="" disabled>
                  Select Task type
                </option>
                <option value="70">Task out of 70%</option>
                <option value="10">Task out of 10%</option>
              </select>
              <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-4 text-gray-500">
                <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
                  <path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z" />
                </svg>
              </div>
            </div>
          </div>
        </div>

        {/* Employee Tasks Card */}
        <div className="bg-white rounded-[1.25rem] shadow-sm border border-gray-200 p-8 h-full flex flex-col">
          <h2 className="text-[1.35rem] font-bold text-gray-900 mb-6 pb-4 border-b border-gray-100">
            Employee Tasks
          </h2>

          <div className="flex flex-col gap-4 mt-2">
            <Link
              href="/team-leader/peer-evaluation"
              className="bg-[#4338ca] hover:bg-[#3730a3] text-white text-sm font-semibold py-3 px-6 rounded-lg text-center transition-colors w-full"
            >
              + Create Peer Tasks
            </Link>
            <Link
              href="/team-leader/self-evaluationform"
              className="bg-[#4338ca] hover:bg-[#3730a3] text-white text-sm font-semibold py-3 px-6 rounded-lg text-center transition-colors w-full"
            >
              + Create Self-Evaluation Tasks
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
