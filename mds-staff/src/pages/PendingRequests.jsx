import { tutorialStep } from '../tutorial/tutorial-steps';
import React, { useState } from 'react';
import { FilePlus2, Files, FilePenLine, Search, X } from 'lucide-react';
import InitialRecordList from '../modules/pending-requests/components/initial-record-list';
import RecordUpdateList from '../modules/pending-requests/components/review-sections/record-update/record-update-list';
import CombinedRequestList from '../modules/pending-requests/components/combined-request-list';
import StatusFilter from '../modules/pending-requests/components/status-filter';
import { DEFAULT_REQUEST_STATUSES, sameStatuses } from '../modules/pending-requests/components/request-list-utils';
import ModuleHeader from '../components/ui/ModuleHeader';
import '../modules/pending-requests/components/review-sections/record-review.css';

const REQUEST_TYPES = [
  { value: 'all', label: 'All requests', icon: Files },
  { value: 'Initial Record', label: 'Initial records', icon: FilePlus2 },
  { value: 'Record Update', label: 'Record updates', icon: FilePenLine },
];

const PendingRequests = () => {
  const [filterType, setFilterType] = useState('Initial Record');
  const [filterStatus, setFilterStatus] = useState(DEFAULT_REQUEST_STATUSES);
  const [searchQuery, setSearchQuery] = useState('');
  const hasActiveFilters = Boolean(searchQuery) || !sameStatuses(filterStatus, DEFAULT_REQUEST_STATUSES);
  const listProps ={ externalStatusFilter: filterStatus, showStatusFilter: false, searchQuery };

  return (
    <div data-tutorial-page="pending" data-tutorial-view="pending" className="request-workspace">
      <ModuleHeader
        tabsTutorial={tutorialStep("type", "Request type", "Switch between initial submissions and updates, or choose All requests to view both.")}
        title="Record Requests"
        description="Review initial submissions and patient record updates"
        tabs={REQUEST_TYPES.map(({ value, label, icon: Icon }) => ({ key: value, label, icon: <Icon size={16} aria-hidden="true" /> }))}
        activeKey={filterType}
        onChange={setFilterType}
        ariaLabel="Request type"
      />
      <div className="request-card">
      <div className="request-toolbar">
        <div {...tutorialStep("filters", "Find a submission", "Search loaded requests by name, ID, or email and use the status filter to narrow the queue.")} className="request-global-filters">
          <label className="request-field request-search-field">
            <span className="sr-only">Search loaded requests</span>
            <span className="request-search-input">
              <Search size={14} aria-hidden="true" />
              <input type="search" aria-label="Search loaded requests" placeholder="Search by name, ID, or email…" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} />
            </span>
          </label>
          <StatusFilter value={filterStatus} onChange={setFilterStatus} />
          {/* Always mounted (hidden when idle) so the toolbar never shifts when filters change. */}
          <button type="button" className="request-reset" data-hidden={!hasActiveFilters}
            disabled={!hasActiveFilters} aria-hidden={!hasActiveFilters || undefined}
            onClick={() => { setSearchQuery(''); setFilterStatus(DEFAULT_REQUEST_STATUSES); }}>
            <X size={14} aria-hidden="true" />Clear filters
          </button>
        </div>
      </div>
      <div data-tutorial-view={`requests-${filterType}`}>
      {filterType === 'all' && <CombinedRequestList statusFilter={filterStatus} searchQuery={searchQuery} />}
      {filterType === 'Initial Record' && <InitialRecordList {...listProps} />}
      {filterType === 'Record Update' && <RecordUpdateList {...listProps} />}
      </div>
      </div>
    </div>
  );
};

export default PendingRequests;
