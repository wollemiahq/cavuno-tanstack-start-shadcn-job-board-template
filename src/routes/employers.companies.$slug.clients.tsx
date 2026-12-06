import { createFileRoute, useRouter } from '@tanstack/react-router';

import { m } from '../paraglide/messages';
import {
  cancelAgencyClientRequest,
  requestAgencyClients,
  searchAgencyClients,
  uploadAgencyClientLogo,
} from '../server/employers';
import {
  CompanyClientsPageView,
  createCompanyClientsLoader,
} from './-employers.company-clients';

import { toastActionError, toastActionSuccess } from '@/lib/action-toast';
import { headTitle } from '@/lib/page-title';

export const Route = createFileRoute('/employers/companies/$slug/clients')({
  loader: createCompanyClientsLoader(),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: headTitle(loaderData?.seo.boardName, m.employerClients_title()),
      },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  staticData: { ownsMain: true },
  component: CompanyClientsPage,
});

function CompanyClientsPage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  return (
    <CompanyClientsPageView
      data={data}
      actions={{
        searchAgencyClients,
        uploadAgencyClientLogo,
        requestAgencyClients,
        cancelAgencyClientRequest,
        invalidate: () => router.invalidate(),
        toastError: (message) => void toastActionError(message),
        toastSuccess: (message) => void toastActionSuccess(message),
      }}
    />
  );
}
