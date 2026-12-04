import { GlpiClient } from '../services/glpi-client';

describe('GlpiClient - cabeçalhos extras', () => {
    let fetchMock: jest.SpyInstance;

    beforeEach(() => {
        // @ts-ignore
        fetchMock = jest.spyOn(global, 'fetch');
        fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ session_token: 's1' }) });
    });

    afterEach(() => fetchMock.mockRestore());

    it('envia os cabeçalhos extras em toda requisição', async () => {
        const client = new GlpiClient({
            url: 'http://glpi.interno', apiVersion: 10, userToken: 'u', appToken: 'a',
            extraHeaders: { 'X-Forwarded-Proto': 'https' },
        });
        await client.initSession();
        const headers = fetchMock.mock.calls[0][1].headers;
        expect(headers['X-Forwarded-Proto']).toBe('https');
        expect(headers['App-Token']).toBe('a');
    });

    it('os cabeçalhos da própria chamada vencem os extras', async () => {
        const client = new GlpiClient({
            url: 'http://glpi.interno', apiVersion: 10, userToken: 'u', appToken: 'a',
            extraHeaders: { 'App-Token': 'extra' },
        });
        await client.initSession();
        expect(fetchMock.mock.calls[0][1].headers['App-Token']).toBe('a');
    });

    it('sem cabeçalhos extras nada muda', async () => {
        const client = new GlpiClient({ url: 'http://glpi.interno', apiVersion: 10, userToken: 'u' });
        await client.initSession();
        expect(fetchMock.mock.calls[0][1].headers['X-Forwarded-Proto']).toBeUndefined();
    });
});
