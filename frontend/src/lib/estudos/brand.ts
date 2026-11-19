export const STUDY_APP_NAME = 'Project Agave';

/** Branding scope only; account identity, routes and the academic product remain stable. */
export function isStudyPublicPage(pathname: string): boolean {
	return pathname === '/estudos' || pathname.startsWith('/estudos/');
}
