import { createContext, useContext } from 'react';

/**
 * Lets a page report its active section (e.g. the selected tab) so the
 * top bar can render it as a breadcrumb: "Inventory › Overview".
 */
export const PageCrumbContext = createContext({ crumb: null, setCrumb: () => {} });

export const usePageCrumb = () => useContext(PageCrumbContext);
