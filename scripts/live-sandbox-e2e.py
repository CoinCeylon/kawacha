# Browser end-to-end check of Live mode in the in-browser sandbox.
# Run: (cd app && npx vite build && npx vite preview --port 4173 &) ; python3 scripts/live-sandbox-e2e.py   (needs: pip install playwright && playwright install chromium)
import asyncio, time
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width':430,'height':1000})
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text) if m.type=='error' and 'ERR_TUNNEL' not in m.text and 'Failed to load resource' not in m.text else None)
        await pg.goto('http://localhost:4173'); await pg.wait_for_timeout(500)
        await pg.click('.langs button[lang=en]')
        await pg.click('text=Use real Cardano')
        await pg.wait_for_selector('text=Use the in-browser sandbox', timeout=60000)
        t=time.time(); await pg.click('text=Use the in-browser sandbox')
        await pg.wait_for_selector('text=Sandbox running', timeout=60000); print('sandbox', round(time.time()-t,1),'s')
        async def wait_idle(): 
            await pg.wait_for_timeout(300)
            await pg.wait_for_selector('.live-busy', state='detached', timeout=180000)
        t=time.time(); await pg.click('text=Get $1,000 test dollars'); await wait_idle(); print('mint', round(time.time()-t,1),'s')
        print('balance:', (await pg.inner_text('.live')).split('test dollars')[0][-40:].replace('\n',' '))
        t=time.time(); await pg.click('text=Lock it on Cardano'); await wait_idle(); print('create', round(time.time()-t,1),'s')
        await pg.screenshot(path='/tmp/live_vault.png', full_page=True)
        txt = await pg.inner_text('.live')
        print('words shown:', 'Write these words down' in txt, '| ready:', txt.split('Ready to claim')[1].split('\n')[1] if 'Ready to claim' in txt else None)
        t=time.time(); await pg.click('button:has-text("Claim $")'); await wait_idle(); print('claim', round(time.time()-t,1),'s')
        await pg.click('text=I have written them down')
        t=time.time(); await pg.click('button:text-is("Add")'); await wait_idle(); print('topup', round(time.time()-t,1),'s')
        t=time.time(); await pg.click('text=Stop and return the rest'); await wait_idle(); print('stop', round(time.time()-t,1),'s')
        log = await pg.inner_text('.live-log')
        print('---activity---'); print(log)
        await pg.screenshot(path='/tmp/live_done.png', full_page=True)
        print('errors:', errs[:5])
        await b.close()
asyncio.run(main())
