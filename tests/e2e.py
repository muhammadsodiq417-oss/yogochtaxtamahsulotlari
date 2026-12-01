"""Brauzerda to‘liq sinov (lokal rejim): sozlash, mahsulot, yuk, arra, sotuv, to‘lov, qaytarish, audit, zaxira, qulf, rollar.
Ishga tushirish: python3 tests/e2e.py [url]"""
import sys, os, re, json, time
from playwright.sync_api import sync_playwright, expect

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/'
SHOTS = '/tmp/shots'
os.makedirs(SHOTS, exist_ok=True)
errors, results = [], []

def step(name):
    results.append(name)
    print('✓', name, flush=True)

def shot(page, name):
    page.screenshot(path=f'{SHOTS}/{name}.png', full_page=False)

def field(page, label):
    return page.locator('label.field', has_text=label).locator('input, textarea, select').first

def fill_num(page, label, value):
    f = field(page, label)
    f.click(); f.fill(''); f.type(str(value)); f.blur()

def pin(page, digits):
    for d in digits:
        page.locator('.keypad button', has_text=re.compile('^' + d + '$')).click()

def toast_has(page, text):
    expect(page.locator('.toast', has_text=text).last).to_be_visible(timeout=5000)

def sheet_closed(page):
    expect(page.locator('.sheet')).to_have_count(0, timeout=5000)

def run(viewport, tag):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or None)
        ctx = b.new_context(viewport=viewport, accept_downloads=True, locale='uz-UZ', timezone_id='Asia/Tashkent', device_scale_factor=1)
        page = ctx.new_page()
        page.on('console', lambda m: errors.append(f'[{tag}] console {m.type}: {m.text}') if m.type == 'error' else None)
        page.on('pageerror', lambda e: errors.append(f'[{tag}] pageerror: {e}'))
        page.goto(URL)

        # 1. Birinchi sozlash
        expect(page.get_by_text('Birinchi sozlash')).to_be_visible(timeout=10000)
        shot(page, f'{tag}-01-setup')
        field(page, 'Biznes nomi').fill('Farg‘ona Yog‘och')
        field(page, 'Ismingiz').fill('Abdulla Karimov')
        field(page, 'Login').fill('abdulla')
        page.locator('#p1').fill('qattiq-parol-1')
        page.locator('#p2').fill('boshqa-parol')
        fill_num(page, 'dollar kursi', '12 790')
        page.get_by_role('button', name='Boshlash').click()
        expect(page.get_by_text('Parollar bir xil emas')).to_be_visible()
        page.locator('#p2').fill('qattiq-parol-1')
        page.get_by_role('button', name='Boshlash').click()
        expect(page.get_by_text('4 xonali PIN')).to_be_visible(timeout=10000)
        pin(page, '1234'); pin(page, '1235')
        expect(page.get_by_text('PINlar bir xil emas')).to_be_visible()
        pin(page, '1234'); pin(page, '1234')
        expect(page.get_by_role('heading', name=re.compile('Omborda|Yuk devori|Bugun'))).to_be_visible(timeout=10000)
        step(f'{tag}: birinchi sozlash, parol tekshiruvi, PIN')
        shot(page, f'{tag}-02-home-empty')

        # 2. Mahsulotlar bo‘limi: yog‘och mahsulotlari
        page.goto(URL + '#/products')
        expect(page.get_by_text('Hali mahsulot yo‘q')).to_be_visible()
        page.get_by_role('button', name='Mahsulot', exact=True).click()
        fill_num(page, 'Sotuv narxi', '3 950 000')
        fill_num(page, 'Arrachi haqi', '1 500')   # 1 dona taxta uchun arrachiga 1 500 so‘m
        expect(page.locator('.sheet').get_by_text('15 000 so‘m')).to_be_visible()
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Mahsulot saqlandi'); sheet_closed(page)
        page.get_by_role('button', name='Mahsulot', exact=True).click()
        page.locator('.sheet .seg button', has_text='Brus').click()
        fill_num(page, 'Qalinligi', '100'); fill_num(page, 'Eni', '100'); fill_num(page, 'Uzunligi', '6000')
        fill_num(page, 'Sotuv narxi', '4 100 000')
        page.get_by_role('button', name='Saqlash').click()
        sheet_closed(page)
        expect(page.get_by_text('Taxta 25×150×6000')).to_be_visible()
        expect(page.get_by_text('Brus 100×100×6000')).to_be_visible()
        expect(page.get_by_text('arrachiga 1 500 so‘m / dona')).to_be_visible()
        expect(page.get_by_text('arrachi haqi belgilanmagan')).to_be_visible()   # brus
        shot(page, f'{tag}-02b-products')
        page.locator('td', has_text='Taxta 25×150×6000').click()
        expect(page.locator('.fig', has_text='Sotuv narxi').locator('.b')).to_have_text(re.compile(r'3\s950\s000'))
        page.goto(URL + '#/settings')
        step(f'{tag}: mahsulotlar bo‘limida qo‘shildi (o‘lcham bo‘yicha hajm)')

        # 3. Kassa boshlang‘ich qoldiq
        page.get_by_role('button', name='Kassa va soliq').click()
        fill_num(page, 'Naqd, so‘m', '5 000 000'); fill_num(page, 'Naqd, $', '1000')
        page.get_by_role('button', name='Saqlash', exact=True).click()
        toast_has(page, 'Saqlandi')
        step(f'{tag}: kassa boshlang‘ich qoldiqlari')

        # 4. Hodim
        page.goto(URL + '#/staff')
        page.get_by_role('button', name=re.compile('^Hodim$')).click()
        field(page, 'Ismi').fill('Dilshod')
        expect(page.locator('.sheet .seg button.on', has_text='Mahsulot turiga qarab')).to_be_visible()
        expect(page.locator('.sheet .alert', has_text='arrachi haqi mahsulotning o‘zida')).to_be_visible()
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Hodim saqlandi')
        step(f'{tag}: ishbay hodim (mahsulot turiga qarab)')

        # 5. Yuk qabul: 10 × 26 sm (tugma bilan), 2 × 30 sm (kiritish bilan)
        page.goto(URL + '#/loads/new')
        sup = page.locator('label.field', has_text='Ta’minotchi').locator('input')
        sup.fill('Ural Taiga MChJ')
        page.get_by_role('button', name=re.compile('Yangi ta’minotchi')).click()
        field(page, 'Mashina raqami').fill('40 123 abc')
        page.locator('.seg button', has_text='Dumaloq (GOST)').click()
        for _ in range(10): page.locator('button', has_text=re.compile(r'^26')).first.click()
        fill_num(page, 'Diametr', '30')
        page.locator('.stepper').first.locator('button[aria-label="Ko‘paytirish"]').click()
        page.get_by_role('button', name='Qo‘shish', exact=True).click()
        expect(page.locator('tfoot').get_by_text('4,940 m³')).to_be_visible()
        fill_num(page, '1 m³ narxi', '128')
        fill_num(page, 'Hozir to‘landi', '200')
        shot(page, f'{tag}-03-load-new')
        page.get_by_role('button', name='Yukni qabul qilish').click()
        toast_has(page, 'Yuk qabul qilindi')
        expect(page.get_by_text('$632,32').first).to_be_visible()
        step(f'{tag}: yuk qabul (GOST 2708: 4,94 m³ × $128 = $632,32)')

        # takroriy yuk ogohlantirishi
        page.goto(URL + '#/loads/new')
        page.locator('label.field', has_text='Ta’minotchi').locator('input').fill('Ural')
        page.locator('.panel .li', has_text='Ural Taiga MChJ').click()
        page.locator('.seg button', has_text='Dumaloq (GOST)').click()
        for _ in range(10): page.locator('button', has_text=re.compile(r'^26')).first.click()
        fill_num(page, 'Diametr', '30'); page.locator('.stepper').first.locator('button[aria-label="Ko‘paytirish"]').click(); page.get_by_role('button', name='Qo‘shish', exact=True).click()
        fill_num(page, '1 m³ narxi', '128')
        page.get_by_role('button', name='Yukni qabul qilish').click()
        expect(page.get_by_text('Takroriy yuk?')).to_be_visible()
        page.get_by_role('button', name='Bekor qilish').last.click()
        step(f'{tag}: takroriy yuk ushlandi')

        # 5b. O‘lcham bo‘yicha (standart usul): 6 m × 20 × 15 sm × 40 = 7,2 m³; + 4 m × 15 × 15 sm × 10 = 0,9 m³
        page.goto(URL + '#/settings'); page.goto(URL + '#/loads/new')
        expect(page.locator('.seg button[aria-pressed="true"], .seg button.on', has_text='O‘lcham bo‘yicha').first).to_be_visible()
        fill_num(page, 'Eni', '20'); fill_num(page, 'Qalinligi', '15')
        page.locator('label.field', has_text='Soni').locator('input').fill('40')
        expect(page.get_by_text('kiritilmoqda')).to_be_visible()
        expect(page.locator('tfoot').get_by_text('7,200 m³')).to_be_visible()
        page.get_by_role('button', name='Qo‘shish', exact=True).click()
        fill_num(page, 'Uzunlik', '4'); fill_num(page, 'Eni', '15'); fill_num(page, 'Qalinligi', '15')
        page.locator('label.field', has_text='Soni').locator('input').fill('10')
        expect(page.locator('tfoot').get_by_text('8,100 m³')).to_be_visible()
        expect(page.locator('.panel').get_by_text('50 dona yog‘och')).to_be_visible()
        shot(page, f'{tag}-03b-load-size')
        step(f'{tag}: o‘lcham bo‘yicha hajm (7,2 + 0,9 = 8,1 m³, 50 dona)')

        # 6. Arraga berish: 10 × 26
        page.goto(URL + '#/saw')
        expect(page.get_by_role('heading', name='Mahsulotlar va arrachi haqi')).to_have_count(0)   # arra sexidan ajratilgan
        page.get_by_role('button', name='Yog‘ochni arraga berish').click()
        page.locator('.sheet button', has_text='Dilshod').click()
        row26 = page.locator('.sheet .row', has_text='26 sm')
        for _ in range(10): row26.locator('button[aria-label="Ko‘paytirish"]').click()
        expect(page.locator('.sheet').get_by_text('3,90 m³')).to_be_visible()
        page.get_by_role('button', name='Arraga berish', exact=True).click()
        toast_has(page, 'Arraga berildi')
        step(f'{tag}: arraga berish (3,90 m³)')

        # 7. Tayyor mahsulot: 100 dona taxta, partiya tugadi
        page.get_by_role('button', name='Tayyor kiritish').first.click()
        st = page.locator('.sheet .stepper input')
        st.fill('100')
        page.locator('.sheet label.check').click()
        shot(page, f'{tag}-04-output')
        expect(page.locator('.sheet').get_by_text('150 000 so‘m')).to_be_visible()   # 100 × 1 500
        page.get_by_role('button', name='Kiritish', exact=True).click()
        toast_has(page, 'Ish haqi: 150 000')
        expect(page.get_by_text(re.compile('Yakunlangan partiyalar'))).to_be_visible()
        expect(page.get_by_text(re.compile(r'1 dona yog‘ochdan: 10 dona Taxta'))).to_be_visible()
        step(f'{tag}: tayyor mahsulot 100 dona, partiya yakunlandi')
        # ortiqcha chiqim bloklanishi
        page.get_by_role('button', name='Yog‘ochni arraga berish').click()
        page.locator('.sheet button', has_text='Dilshod').click()
        page.locator('.sheet .row', has_text='30 sm').locator('button[aria-label="Ko‘paytirish"]').click()
        page.get_by_role('button', name='Arraga berish', exact=True).click()
        toast_has(page, 'Arraga berildi')
        page.get_by_role('button', name='Tayyor kiritish').first.click()
        page.locator('.sheet select').nth(1).select_option(label='Brus 100×100×6000')
        page.locator('.sheet .stepper input').fill('20')
        expect(page.locator('.sheet .alert', has_text='oshib ketdi')).to_be_visible()
        expect(page.locator('.sheet .alert.warn', has_text='arrachi haqi belgilanmagan')).to_be_visible()
        page.locator('.sheet .stepper input').fill('5')
        page.get_by_role('button', name='Kiritish', exact=True).click()
        toast_has(page, 'Kiritildi')
        step(f'{tag}: yog‘ochdan ko‘p mahsulot kiritish bloklandi')
        shot(page, f'{tag}-05-saw')

        # 7b. Andoza: 1 m³ xom yog‘ochdan 0,4 m³ taxta + 0,2 m³ brus
        page.goto(URL + '#/settings')
        page.get_by_role('button', name='Stanok va andoza').click()
        page.get_by_role('button', name='Andoza', exact=True).click()
        lines = page.locator('.sheet .line-ed')
        expect(lines).to_have_count(2)
        lines.nth(0).locator('select').select_option(label='Taxta 25×150×6000')
        lines.nth(0).locator('input.inp').fill('0,4')
        lines.nth(1).locator('select').select_option(label='Brus 100×100×6000')
        lines.nth(1).locator('.seg button', has_text='metr').click()
        lines.nth(1).locator('input.inp').fill('20')   # 20 metr brus = 0,2 m³
        expect(page.locator('.sheet').get_by_text(re.compile(r'0,600\s*m³ \(60%\)'))).to_be_visible()
        shot(page, f'{tag}-05b-recipe')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Andoza saqlandi'); sheet_closed(page)
        expect(page.get_by_text(re.compile('1 m³ dan: Taxta'))).to_be_visible()
        step(f'{tag}: andoza (1 m³ dan 0,4 m³ taxta + 20 metr brus = 60%)')

        # 7c. Buyruq: qolgan 30 sm g‘o‘ladan (0,52 m³) andoza bo‘yicha → taxta 9 dona, brus 2 dona
        page.goto(URL + '#/saw')
        page.get_by_role('button', name='Arrachiga buyruq').click()
        page.locator('.sheet button', has_text='Dilshod').click()
        expect(page.locator('.sheet .line-ed')).to_have_count(2)
        expect(page.locator('.sheet').get_by_text(re.compile(r'^= 9 dona'))).to_be_visible()
        expect(page.locator('.sheet').get_by_text(re.compile(r'^= 2 dona'))).to_be_visible()
        shot(page, f'{tag}-05c-order')
        page.get_by_role('button', name='Buyruq berish', exact=True).click()
        toast_has(page, 'Buyruq berildi'); sheet_closed(page)
        card = page.locator('article.order')
        expect(card.get_by_text(re.compile(r'30\s*sm'))).to_be_visible()
        expect(card.get_by_text(re.compile('26–30'))).to_have_count(0)  # faqat qolgan 30 sm ko‘rsatiladi
        expect(card.get_by_text('0 / 9 dona')).to_be_visible()
        expect(card.get_by_text('0 / 2 dona')).to_be_visible()
        step(f'{tag}: arrachiga buyruq (0,52 m³ → taxta 9 dona, brus 2 dona)')

        # 7d. Arrachi buyruq bo‘yicha g‘o‘la beradi va mahsulot kiritadi
        card.get_by_role('button', name='Yog‘och berish').click()
        expect(page.locator('.sheet .io-in')).to_be_visible()
        page.locator('.sheet .row', has_text='30 sm').locator('button[aria-label="Ko‘paytirish"]').click()
        page.get_by_role('button', name='Arraga berish', exact=True).click()
        toast_has(page, 'Arraga berildi'); sheet_closed(page)
        expect(card.get_by_text(re.compile(r'Arraga berildi: 0,52'))).to_be_visible()
        card.get_by_role('button', name='Mahsulot kiritish').click()
        expect(page.locator('.sheet .plan-pick button')).to_have_count(2)
        page.locator('.sheet .stepper input').fill('9')
        page.get_by_role('button', name='Kiritish', exact=True).click()
        toast_has(page, 'Kiritildi: Taxta'); sheet_closed(page)
        card.get_by_role('button', name='Mahsulot kiritish').click()
        page.locator('.sheet .plan-pick button', has_text='Brus').click()
        expect(page.locator('.sheet div.small', has_text=re.compile(r'Buyruq: 2 dona, chiqdi 0, qoldi 2'))).to_be_visible()
        page.locator('.sheet .stepper input').fill('2')
        page.get_by_role('button', name='Kiritish', exact=True).click()
        toast_has(page, 'Kiritildi: Brus'); sheet_closed(page)
        expect(card.locator('.chip.ok', has_text='Bajarildi')).to_be_visible()
        expect(page.locator('.flow-in').get_by_text(re.compile(r'6\s*m,\s*30\s*sm'))).to_be_visible()
        expect(page.locator('.flow-out td', has_text='Brus 100×100×6000')).to_be_visible()
        shot(page, f'{tag}-05d-saw-orders')
        page.locator('.flow-in').scroll_into_view_if_needed(); time.sleep(0.3)
        shot(page, f'{tag}-05e-saw-flow')
        step(f'{tag}: buyruq bajarildi; kirdi/chiqdi jadvali (o‘lcham va mahsulot nomi)')

        # 8. Sotuv: yangi mijoz, 40 dona taxta, 2 000 000 naqd, qolgani nasiya
        page.goto(URL + '#/sales/new')
        page.locator('label.field', has_text='Mijoz').locator('input').fill('Akmal Qurilish')
        page.get_by_role('button', name=re.compile('Yangi mijoz')).click()
        page.locator('label.field', has_text='Miqdor').locator('input').first.fill('140')
        expect(page.get_by_text(re.compile('Omborda yetarli emas'))).to_be_visible()
        page.locator('label.field', has_text='Miqdor').locator('input').first.fill('40')
        expect(page.locator('.inp', has_text='3 555 000 so‘m').first).to_be_visible()
        fill_num(page, 'Naqd', '2 000 000')
        shot(page, f'{tag}-06-sale-new')
        page.get_by_role('button', name='Sotuvni yakunlash').click()
        toast_has(page, 'Sotuv saqlandi')
        expect(page.get_by_text('1 555 000 so‘m').first).to_be_visible()
        step(f'{tag}: sotuv 3 555 000, nasiya 1 555 000, ombor yetmasa bloklanadi')
        sale_url = page.url

        # 9. Qaytarish 4 dona
        page.get_by_role('button', name=re.compile('Qaytarish')).click()
        page.locator('.stepper button[aria-label="Ko‘paytirish"]').first.click(click_count=4)
        page.get_by_role('button', name='Qaytarishni saqlash').click()
        toast_has(page, 'Qaytarish saqlandi')
        step(f'{tag}: qaytarish (vozvrat) 4 dona')

        # 10. Mijoz to‘lovi
        page.goto(URL + '#/debts')
        page.locator('.li', has_text='Akmal Qurilish').click()
        expect(page.get_by_text('1 199 500 so‘m').first).to_be_visible()  # 1 555 000 − 355 500
        page.get_by_role('button', name='To‘lov qabul qilish').click()
        fill_num(page, 'Summa', '199 500')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'To‘lov saqlandi')
        expect(page.locator('.fig .b', has_text='1 000 000 so‘m')).to_be_visible()
        step(f'{tag}: mijoz qarzi va to‘lov (1 000 000 qoldi), akt sverka')
        shot(page, f'{tag}-07-client')

        # 11. Harajat
        page.goto(URL + '#/expenses')
        page.get_by_role('button', name=re.compile('^Harajat$')).click()
        fill_num(page, 'Summa', '450 000')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Harajat yozildi')
        step(f'{tag}: harajat')

        # 12. Kurs o‘zgarishi
        page.locator('.rate-chip').click()
        fill_num(page, '1 $ necha so‘m', '12 805')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Kurs saqlandi')
        step(f'{tag}: kurs qo‘lda o‘zgartirildi')

        # 13. Bosh panel va ombor
        page.goto(URL + '#/home')
        expect(page.locator('.hero .h1')).to_be_visible()
        time.sleep(0.8)
        shot(page, f'{tag}-08-home')
        page.goto(URL + '#/stock')
        expect(page.locator('td', has_text='Taxta 25×150×6000')).to_be_visible()
        page.locator('.seg button', has_text='dona').first.click()
        expect(page.locator('td b', has_text='73 dona')).to_be_visible()  # 100 + 9 (buyruq) − 40 + 4
        page.locator('td', has_text='Taxta 25×150×6000').click()
        expect(page.locator('.fig .b', has_text='73')).to_be_visible()
        step(f'{tag}: ombor qoldig‘i 73 dona va harakat tarixi')
        shot(page, f'{tag}-09-stock')

        # 14. Audit
        page.goto(URL + '#/audit')
        page.get_by_role('button', name='Hozir tekshirish').click()
        time.sleep(0.8)
        shot(page, f'{tag}-10-audit')
        body = page.inner_text('main')
        assert 'Kritik nomuvofiqlik bor' not in body, 'kutilmagan kritik nomuvofiqlik: ' + body[:1500]
        step(f'{tag}: audit: kritik nomuvofiqlik yo‘q')
        # kassa sanog‘i farqi → nomuvofiqlik
        page.get_by_role('button', name='Kassani sanash').click()
        fill_num(page, 'Haqiqatda sanaldi', '1')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'nomuvofiqlik')
        expect(page.get_by_text('Kassa sanog‘ida farq').first).to_be_visible()
        step(f'{tag}: kassa sanog‘idagi farq nomuvofiqlik sifatida yozildi')
        page.get_by_role('button', name='Hal qilindi deb belgilash').first.click()
        page.locator('.sheet input').fill('Sinov: sanoq xato kiritildi')
        page.get_by_role('button', name='Hal qilindi', exact=True).click()
        step(f'{tag}: nomuvofiqlik izoh bilan yopildi')

        # 15. Zaxira: yuklab olish va tiklash sinovi
        with page.expect_download() as dl:
            page.get_by_role('button', name='Zaxirani yuklab olish').click()
        path = dl.value.path()
        data = json.load(open(path))
        assert data['app'] == 'yogoch-hisob' and len(data['data']['sales']) == 1
        page.locator('input[type=file]').set_input_files(path)
        expect(page.get_by_text('Zaxiradan tiklash')).to_be_visible()
        page.get_by_role('button', name='Tiklash').click()
        toast_has(page, 'Tiklandi')
        # buzilgan fayl rad etiladi
        data['data']['sales'][0]['total'] = 1
        bad = '/tmp/bad-backup.json'; json.dump(data, open(bad, 'w'))
        page.locator('input[type=file]').set_input_files(bad)
        expect(page.locator('.alert', has_text='Nazorat summasi')).to_be_visible()
        step(f'{tag}: zaxira (SHA-256), tiklash, buzilgan fayl rad etildi')

        # 16. Hisobotlar: Excel va CSV
        page.goto(URL + '#/reports')
        for k in ['Ishlab chiqarish', 'Savdo', 'Foyda va kassa', 'Qarzlar', 'Ombor', 'Ish haqi']:
            page.locator('.seg button', has_text=k).first.click()
            expect(page.locator('main h2').first).to_be_visible()
        page.locator('.seg button', has_text='Ishlab chiqarish').first.click()
        expect(page.get_by_role('heading', name=re.compile('Yuk bo‘yicha: kirdi'))).to_be_visible()
        page.locator('.seg button', has_text='Kunlik').first.click()
        daily = page.locator('section.daily')
        expect(daily.get_by_text(re.compile(r'Arraga berildi: 12 dona yog‘och'))).to_be_visible()
        expect(daily.get_by_text(re.compile(r'Dilshod: 163\s500'))).to_be_visible()
        daily.get_by_role('button', name='Eshitish').click()
        expect(daily.get_by_role('button', name='To‘xtatish')).to_be_visible()
        daily.get_by_role('button', name='To‘xtatish').click()
        shot(page, f'{tag}-11b-daily')
        page.locator('.seg button', has_text='Ishlab chiqarish').first.click()
        page.locator('.seg button', has_text='Shu oy').first.click()
        with page.expect_download() as dl:
            page.get_by_role('button', name='Excel').click()
        assert dl.value.suggested_filename.endswith('.xlsx')
        with page.expect_download() as dl2:
            page.get_by_role('button', name='CSV').click()
        assert dl2.value.suggested_filename.endswith('.csv')
        page.locator('.seg button', has_text='Foyda va kassa').first.click()
        shot(page, f'{tag}-11-reports')
        step(f'{tag}: 6 xil hisobot, Excel va CSV fayl')

        # 17. Jurnal: tahrirda oldingi/yangi qiymat
        page.goto(URL + '#/journal')
        expect(page.get_by_text(re.compile('Sotuv: Akmal Qurilish')).first).to_be_visible()
        expect(page.get_by_text(re.compile('Kurs o‘zgardi')).first).to_be_visible()
        step(f'{tag}: amallar jurnali')

        # 18. Sotuvni bekor qilish (sabab bilan) — qaytarish bor bo‘lsa bloklanadi
        page.goto(sale_url)
        page.get_by_role('button', name='Sotuvni bekor qilish').click()
        toast_has(page, 'qaytarish bor')
        step(f'{tag}: bog‘liq yozuvi bor sotuvni bekor qilish bloklandi')

        # 18b. Qurilish mollari: tovar (qop), kirim, sotuv, kam qoldi, admin panel, savdo tahlili
        page.goto(URL + '#/products')
        page.get_by_role('button', name='Tovar', exact=True).click()
        expect(page.locator('.sheet .sheet-h', has_text='Yangi tovar')).to_be_visible()
        field(page, 'Nomi').fill('Sement M400')
        field(page, 'O‘lchov birligi').select_option('qop')
        fill_num(page, 'Sotuv narxi', '65 000'); fill_num(page, 'Kirim narxi', '55 000')
        fill_num(page, 'og‘irligi', '50'); fill_num(page, 'Kam qolish chegarasi', '5')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Mahsulot saqlandi'); sheet_closed(page)
        expect(page.get_by_role('heading', name='Qurilish mollari')).to_be_visible()
        expect(page.get_by_text('Tovar · birligi: qop, 1 qop = 50 kg')).to_be_visible()
        # Ta’minot bo‘limi: yangi kirim sahifasidan yana bir tovar qo‘shiladi va o‘zi tanlanadi
        page.goto(URL + '#/supply')
        expect(page.get_by_text('Bu davrda tovar kirimi yo‘q')).to_be_visible()
        page.locator('button:visible', has_text='Tovar kirimi').first.click()
        page.locator('label.field', has_text='Ta’minotchi').locator('input').fill('Qurilish Savdo')
        page.get_by_role('button', name=re.compile('Yangi ta’minotchi')).click()
        page.get_by_role('button', name='Yangi tovar qo‘shish').click()
        field(page, 'Nomi').fill('Mix 100 mm')
        field(page, 'O‘lchov birligi').select_option('kg')
        fill_num(page, 'Sotuv narxi', '20 000'); page.locator('.sheet label.field', has_text='Kirim narxi').locator('input').fill('15 000')
        page.locator('.sheet').get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Mahsulot saqlandi'); sheet_closed(page)
        expect(page.locator('.line-ed select').first).to_have_value(re.compile('.+'))
        expect(page.locator('.line-ed select option:checked').first).to_have_text(re.compile('^Mix 100 mm'))
        fill_num(page, 'Miqdor', '12,5')
        expect(page.get_by_text('187 500 so‘m').first).to_be_visible()                 # 12,5 kg × 15 000
        page.get_by_role('button', name='Yana mahsulot').click()
        page.locator('.line-ed select').nth(1).select_option(label='Sement M400 · Qurilish mollari (qoldiq 0\u00a0qop)')
        page.locator('.line-ed').nth(1).locator('label.field', has_text='Miqdor').locator('input').fill('20')
        expect(page.locator('.big', has_text='1 287 500')).to_be_visible()                # 187 500 + 20 × 55 000
        fill_num(page, 'Hozir to‘landi', '1 000 000')
        shot(page, f'{tag}-10a-supply-new')
        expect(page.locator('.kv', has_text='Ta’minotchiga qarz').get_by_text('287 500 so‘m')).to_be_visible()
        page.get_by_role('button', name='Kirimni saqlash').click()
        toast_has(page, 'Kirim saqlandi')
        expect(page.locator('.top b', has_text='Qurilish Savdo')).to_be_visible()          # kirim sahifasi
        expect(page.locator('td', has_text='12,5 kg')).to_be_visible()
        page.get_by_role('button', name=re.compile('Ta’minotchi \(akt sverka\)')).click()
        expect(page.get_by_role('heading', name='Shu ta’minotchidan olingan mahsulotlar')).to_be_visible()
        expect(page.locator('td', has_text='Sement M400').first).to_be_visible()
        expect(page.locator('.fig .b', has_text='287 500')).to_be_visible()                 # bizning qarzimiz
        shot(page, f'{tag}-10a2-supplier')
        page.goto(URL + '#/products'); shot(page, f'{tag}-10a3-products-all')
        page.goto(URL + '#/stock')
        expect(page.locator('td b', has_text='20 qop')).to_be_visible()
        page.goto(URL + '#/sales/new')
        page.locator('section .panel select').first.select_option(label='Sement M400 (qoldiq 20\u00a0qop)')
        fill_num(page, 'Miqdor', '16')
        expect(page.get_by_text('Sotuvdan keyin kam qoladi: Sement M400 (4 qop)')).to_be_visible()
        expect(page.get_by_text('800 kg').first).to_be_visible()                                 # 16 × 50 kg
        fill_num(page, 'Naqd', '1 040 000')
        expect(page.locator('.big', has_text='1 040 000')).to_be_visible()
        shot(page, f'{tag}-10b-goods-sale')
        page.get_by_role('button', name='Sotuvni yakunlash').click()
        toast_has(page, 'Sotuv saqlandi')
        page.goto(URL + '#/stock')
        expect(page.locator('.alert', has_text='Kam qolgan')).to_be_visible()
        expect(page.locator('.alert', has_text='Sement M400: 4 qop')).to_be_visible()
        page.goto(URL + '#/panel')
        expect(page.locator('.top b', has_text='Admin panel')).to_be_visible()
        expect(page.locator('.alert', has_text='Kam qolgan mahsulot')).to_be_visible()
        expect(page.locator('.fig', has_text='Savdo, bugun').locator('.b')).to_have_text(re.compile(r'4\s595\s000'))   # 3 555 000 + 1 040 000
        shot(page, f'{tag}-10c-panel')
        page.goto(URL + '#/reports')
        page.locator('.seg button', has_text='Savdo tahlili').first.click()
        expect(page.get_by_role('heading', name='Eng ko‘p sotilgan')).to_be_visible()
        expect(page.get_by_role('heading', name='Mahsulotlar: qaysi qanday sotilmoqda')).to_be_visible()
        expect(page.locator('td', has_text='Sement M400').first).to_be_visible()
        shot(page, f'{tag}-10d-analysis')
        step(f'{tag}: mahsulotlar, ta’minot va ta’minotchi bo‘limlari; tovar (qop, kg): kirim, sotuv, og‘irlik, kam qoldi, admin panel, tahlil')

        # 19. Foydalanuvchi va rol
        page.goto(URL + '#/settings')
        page.get_by_role('button', name='Foydalanuvchilar').click()
        page.get_by_role('button', name=re.compile('^Foydalanuvchi$')).click()
        field(page, 'Ismi').fill('Nodira')
        field(page, 'Login').fill('nodira')
        page.locator('.sheet input[type=password]').fill('sotuvchi-123')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Saqlandi')
        step(f'{tag}: sotuvchi foydalanuvchi ochildi')

        # 20. Qulf va PIN
        page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
        page.goto(URL + '#/home')
        page.locator('button.avatar.mob').click() if viewport['width'] < 900 else page.locator('.side .me').click()
        page.get_by_role('button', name='Ilovani qulflash').click()
        expect(page.get_by_text('PINni kiriting')).to_be_visible()
        pin(page, '0000')
        expect(page.get_by_text('PIN noto‘g‘ri')).to_be_visible()
        pin(page, '1234')
        expect(page.locator('.top')).to_be_visible()
        step(f'{tag}: qulf, noto‘g‘ri PIN, ochish')

        # 21. Chiqish, noto‘g‘ri parol, sotuvchi bilan kirish (qurilma tasdig‘i)
        page.locator('button.avatar.mob').click() if viewport['width'] < 900 else page.locator('.side .me').click()
        page.get_by_role('button', name='Chiqish').click()
        page.locator('#login').fill('nodira'); page.locator('#pass').fill('xato-parol')
        page.get_by_role('button', name='Kirish').click()
        expect(page.get_by_text(re.compile('Yana 4 ta urinish'))).to_be_visible()
        page.locator('#pass').fill('sotuvchi-123')
        page.get_by_role('button', name='Kirish').click()
        expect(page.get_by_text('hali tasdiqlanmagan')).to_be_visible()
        step(f'{tag}: noto‘g‘ri parol cheklovi, yangi qurilma tasdig‘i so‘raldi')
        page.get_by_role('button', name='Boshqa login bilan kirish').click()
        page.locator('#login').fill('abdulla'); page.locator('#pass').fill('qattiq-parol-1')
        page.get_by_role('button', name='Kirish').click()
        expect(page.get_by_text('4 xonali PIN')).to_be_visible()
        pin(page, '1234'); pin(page, '1234')
        page.goto(URL + '#/settings')
        page.get_by_role('button', name='Foydalanuvchilar').click()
        page.locator('.li', has_text='Nodira').first.wait_for()
        page.get_by_role('button', name='Tasdiqlash').first.click()
        page.locator('button.avatar.mob').click() if viewport['width'] < 900 else page.locator('.side .me').click()
        page.get_by_role('button', name='Chiqish').click()
        page.locator('#login').fill('nodira'); page.locator('#pass').fill('sotuvchi-123')
        page.get_by_role('button', name='Kirish').click()
        expect(page.get_by_text('4 xonali PIN')).to_be_visible()
        pin(page, '5678'); pin(page, '5678')
        page.goto(URL + '#/reports')
        expect(page.locator('.top b', has_text='Bosh panel')).to_be_visible()
        page.goto(URL + '#/loads')
        expect(page.locator('.top b', has_text='Bosh panel')).to_be_visible()
        page.goto(URL + '#/sales')
        expect(page.locator('.top b', has_text='Sotuv')).to_be_visible()
        page.goto(URL + '#/home'); time.sleep(0.5)
        assert 'Ta’minotchiga qarzimiz' not in page.inner_text('main')
        expect(page.get_by_role('heading', name=re.compile('Mening savdom'))).to_be_visible()
        page.goto(URL + '#/panel')
        expect(page.locator('.top b', has_text='Bosh panel')).to_be_visible()   # admin panel sotuvchiga yopiq
        page.goto(URL + '#/home'); time.sleep(0.3)
        shot(page, f'{tag}-12-seller')
        step(f'{tag}: sotuvchi roli: hisobot va yuk bo‘limi yopiq, moliya ko‘rinmaydi')

        # 22. Arrachi: buyruqni ko‘radi va bajaradi, lekin o‘zi buyruq bera olmaydi
        me_btn = lambda: page.locator('button.avatar.mob').click() if viewport['width'] < 900 else page.locator('.side .me').click()
        def login_owner():
            page.locator('#login').fill('abdulla'); page.locator('#pass').fill('qattiq-parol-1')
            page.get_by_role('button', name='Kirish').click()
            expect(page.get_by_text('4 xonali PIN')).to_be_visible(); pin(page, '1234'); pin(page, '1234')
        me_btn(); page.get_by_role('button', name='Chiqish').click()
        login_owner()
        page.goto(URL + '#/settings')
        page.get_by_role('button', name='Foydalanuvchilar').click()
        page.get_by_role('button', name=re.compile('^Foydalanuvchi$')).click()
        field(page, 'Ismi').fill('Dilshod')
        field(page, 'Login').fill('dilshod')
        page.locator('.sheet input[type=password]').fill('arrachi-123')
        field(page, 'Roli').select_option('arrachi')
        field(page, 'Hodim kartasi').select_option(label='Dilshod')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Saqlandi')
        me_btn(); page.get_by_role('button', name='Chiqish').click()
        page.locator('#login').fill('dilshod'); page.locator('#pass').fill('arrachi-123')
        page.get_by_role('button', name='Kirish').click()
        expect(page.get_by_text('hali tasdiqlanmagan')).to_be_visible()
        page.get_by_role('button', name='Boshqa login bilan kirish').click()
        login_owner()
        page.goto(URL + '#/settings')
        page.get_by_role('button', name='Foydalanuvchilar').click()
        page.get_by_role('button', name='Tasdiqlash').first.click()
        me_btn(); page.get_by_role('button', name='Chiqish').click()
        page.locator('#login').fill('dilshod'); page.locator('#pass').fill('arrachi-123')
        page.get_by_role('button', name='Kirish').click()
        expect(page.get_by_text('4 xonali PIN')).to_be_visible()
        pin(page, '4321'); pin(page, '4321')
        page.goto(URL + '#/home')
        expect(page.get_by_role('heading', name=re.compile('Mening ishim'))).to_be_visible()
        expect(page.locator('.fig', has_text='ish haqi').locator('.b', has_text='163 500')).to_be_visible()   # 109 taxta × 1 500; brus uchun haq yo‘q
        expect(page.get_by_text(re.compile('arrachi haqi belgilanmagan: Brus'))).to_be_visible()
        shot(page, f'{tag}-12b-sawyer-home')
        page.goto(URL + '#/saw')
        card = page.locator('article.order')
        expect(card).to_be_visible()
        expect(card.get_by_text('9 / 9 dona')).to_be_visible()
        expect(card.get_by_role('button', name='Yog‘och berish')).to_be_visible()
        expect(card.get_by_role('button', name='Yopish')).to_have_count(0)
        expect(page.get_by_role('button', name='Arrachiga buyruq')).to_have_count(0)
        expect(page.get_by_role('button', name='Andoza', exact=True)).to_have_count(0)
        shot(page, f'{tag}-13-sawyer')
        step(f'{tag}: arrachi o‘z buyrug‘ini ko‘radi; buyruq va andoza bera olmaydi')
        b.close()

for vp, tag in [({'width': 390, 'height': 844}, 'mob'), ({'width': 1440, 'height': 900}, 'desk')]:
    try:
        run(vp, tag)
    except Exception as e:
        print('✗ XATO', tag, ':', str(e)[:2500])
        errors.append(f'[{tag}] FAIL: {str(e)[:500]}')
        break

print('\nO‘tdi:', len(results))
if errors:
    print('Xatolar:'); [print(' -', e) for e in errors]
    sys.exit(1)
