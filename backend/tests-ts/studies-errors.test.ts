import {editorialErrorCode} from '../src/services/studies/errors';
describe('safe editor error surface',()=>{
 test('returns allowlisted structural feedback from PostgreSQL',()=>{expect(editorialErrorCode(new Error('INVALID_CE_KEY'))).toBe('INVALID_CE_KEY');expect(editorialErrorCode(new Error('OBJECTIVE_NOT_IN_TOPIC_CONTRACT'))).toBe('OBJECTIVE_NOT_IN_TOPIC_CONTRACT');});
 test('never forwards raw SQL, provider bodies or credentials',()=>{expect(editorialErrorCode(new Error('postgres://private:secret@host SQL detail'))).toBe('EDITORIAL_OPERATION_FAILED');expect(editorialErrorCode({code:'23505',detail:'private body'})).toBe('IDENTITY_CONFLICT');});
});
