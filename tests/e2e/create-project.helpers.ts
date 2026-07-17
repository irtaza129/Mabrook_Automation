import type { CreateProjectPage } from '../../pages/CreateProjectPage';
import type { Locator } from '@playwright/test';
import type { ProjectBasics } from '../../pages/CreateProjectPage';

export function defaultProjectBasics(title: string): ProjectBasics {
  return {
    title,
    description: 'this is test description',
    softCap: '200',
    hardCap: '10000',
    country: 'Algeria',
    lockingPeriodDays: '2',
    dividend: '10',
    estimatedRoi: '5',
    payoutFrequency: 'Half Yearly',
    tokenName: 'Omandam',
    tokenShortName: 'OM',
    tokenValueCad: '10',
  };
}

/** Full wizard: basics → overview → updates → team → milestone → FAQ → documents → publish. */
export async function publishProject(
  createProject: CreateProjectPage,
  createButton: Locator,
  { title }: { title: string },
): Promise<void> {
  await createProject.openCreateForm(createButton);

  await createProject.fillBasics(defaultProjectBasics(title));
  await createProject.saveThenGoTo(/\+?\s*Add New Overview/i);

  await createProject.fillOverview({
    headline: 'this is overview',
    description: 'this is overview body',
  });
  await createProject.saveThenGoTo(/\+?\s*Add New Updates/i);

  await createProject.fillUpdates({
    headline: 'project update',
    description: 'update details',
  });
  await createProject.saveThenGoTo(/\+?\s*Add New Team Member/i);

  await createProject.fillTeamMember({
    firstName: 'Hafeez',
    lastName: 'Afzal',
    designation: 'owner',
    bio: 'team bio',
  });
  await createProject.saveThenGoTo(/\+?\s*Add New Milestone/i);

  await createProject.fillMilestone({
    headline: 'milestone',
    status: 'pending',
    description: 'milestone details',
  });
  await createProject.saveThenGoTo(/\+?\s*Add New FAQ/i);

  await createProject.fillFaq({
    question: 'this is me',
    answer: 'this is you',
  });
  await createProject.saveThenGoTo(/\+?\s*Add or drag/i);

  await createProject.uploadDocuments();
  await createProject.saveThenPublish();
}
