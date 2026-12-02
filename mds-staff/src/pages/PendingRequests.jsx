import { tutorialStep } from '../tutorial/tutorial-steps';
import React, { useState } from 'react';
import { FilePlus2, Files, FilePenLine, Search, X } from 'lucide-react';
import InitialRecordList from '../modules/pending-requests/components/initial-record-list';
import RecordUpdateList from '../modules/pending-requests/components/review-sections/record-update/record-update-list';
import CombinedRequestList from '../modules/pending-requests/components/combined-request-list';
import StatusFilter from '../modules/pending-requests/components/status-filter';
import { DEFAULT_REQUEST_STATUSES } from '../modules/pending-requests/components/request-list-utils';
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
  const listProps = { externalStatusFilter: filterStatus, showStatusFilter: false, searchQuery };

  return (
    <div data-tutorial-page="pending" data-tutorial-view="pending" className="request-workspace">
      <header className="request-page-heading">
        <div>
          <h1>Record Requests</h1>
          <p className="request-description">Review initial submissions and patient record updates</p>
        </div>
        <div {...tutorialStep("type", "Request type", "Switch between initial submissions and updates, or choose All requests to view both.")} className="request-type-switch" role="group" aria-label="Request type">
          {REQUEST_TYPES.map(({ value, label, icon }) => {
            const Icon = icon;
            return (
              <button key={value} type="button" aria-pressed={filterType === value} onClick={() => setFilterType(value)}>
                <Icon size={16} aria-hidden="true" />{label}
              </button>
            );
          })}
        </div>
      </header>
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
          {(searchQuery || filterStatus.length !== DEFAULT_REQUEST_STATUSES.length
            || !DEFAULT_REQUEST_STATUSES.every((status) => filterStatus.includes(status))) && (
            <button type="button" className="request-reset" onClick={() => { setSearchQuery(''); setFilterStatus(DEFAULT_REQUEST_STATUSES); }}>
              <X size={14} aria-hidden="true" />Clear filters
            </button>
          )}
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
