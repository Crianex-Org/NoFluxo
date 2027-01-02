export type StatusRequisito = 'ok' | 'fail' | 'unknown' | 'manual';

export type Requisito = {
	id: string;
	titulo: string;
	detalhe: string;
	valor?: string;
	status: StatusRequisito;
};
