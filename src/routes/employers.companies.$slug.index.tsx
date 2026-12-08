import {
  createFileRoute,
  getRouteApi,
  useRouter,
} from '@tanstack/react-router';

import { parseCompanyJobsSearch } from '../lib/company-jobs-search';
import { m } from '../paraglide/messages';
import { deleteJob, publishJob, unpublishJob } from '../server/employers';
import { getJobPostingCheckout } from '../server/post';
import {
  CompanyJobsPageView,
  createCompanyJobsLoader,
} from './-employers.company-jobs';

import { toastActionError, toastActionSuccess } from '@/lib/action-toast';
import { headTitle } from '@/lib/page-title';
import type { UrlSearchInput } from '@/lib/pagination';

const rootApi = getRouteApi('__root__');

export const Route = createFileRoute('/employers/companies/$slug/')({
  validateSearch: (search: UrlSearchInput) => parseCompanyJobsSearch(search),
  loaderDeps: ({ search: { clientCompanyId } }) => ({ clientCompanyId }),
  loader: createCompanyJobsLoader(),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: headTitle(
          loaderData?.seo.boardName,
          m.employerCompany_metaTitle(),
        ),
      },
    ],
  }),
  staticData: { ownsMain: true },
  component: CompanyJobsPage,
});

function CompanyJobsPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const router = useRouter();
  const { board, contactEnabled } = rootApi.useLoaderData();
  return (
    <CompanyJobsPageView
      data={data}
      search={search}
      contact={{
        boardName: board.name,
        contactPage: contactEnabled,
        email: board.footer.contactEmail,
      }}
      actions={{
        deleteJob,
        publishJob,
        unpublishJob,
        invalidate: () => router.invalidate(),
        navigateToEdit: (slug, jobId) =>
          router.navigate({
            to: '/employers/companies/$slug/jobs/$jobId/edit',
            params: { slug, jobId },
          }),
        dismissJoined: (slug) =>
          router.navigate({
            to: '/employers/companies/$slug',
            params: { slug },
            search: ({ joined: _joined, ...rest }) => rest,
            replace: true,
          }),
        onClientFilterChange: (slug, clientCompanyId) =>
          router.navigate({
            to: '/employers/companies/$slug',
            params: { slug },
            search: (prev) => {
              const next = { ...prev };
              if (clientCompanyId) {
                next.clientCompanyId = clientCompanyId;
              } else {
                delete next.clientCompanyId;
              }
              return next;
            },
          }),
        toastError: (message) => void toastActionError(message),
        toastSuccess: (message) => void toastActionSuccess(message),
        getJobPostingCheckout,
      }}
    />
  );
}
