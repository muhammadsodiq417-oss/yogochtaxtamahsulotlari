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
        b = p.chromium.launch()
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

        # 2. Sozlamalar: mahsulotlar
        page.goto(URL + '#/settings')
        page.get_by_role('button', name='Mahsulot va stanok').click()
        page.get_by_role('button', name='Mahsulot', exact=True).click()
        fill_num(page, 'Sotuv narxi', '3 950 000')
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
        step(f'{tag}: mahsulotlar qo‘shildi (o‘lcham bo‘yicha hajm)')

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
        fill_num(page, '1 m³ uchun', '45 000')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Hodim saqlandi')
        step(f'{tag}: ishbay hodim')

        # 5. Yuk qabul: 10 × 26 sm (tugma bilan), 2 × 30 sm (kiritish bilan)
        page.goto(URL + '#/loads/new')
        sup = page.locator('label.field', has_text='Ta’minotchi').locator('input')
        sup.fill('Ural Taiga MChJ')
        page.get_by_role('button', name=re.compile('Yangi ta’minotchi')).click()
        field(page, 'Mashina raqami').fill('40 123 abc')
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
        for _ in range(10): page.locator('button', has_text=re.compile(r'^26')).first.click()
        fill_num(page, 'Diametr', '30'); page.locator('.stepper').first.locator('button[aria-label="Ko‘paytirish"]').click(); page.get_by_role('button', name='Qo‘shish', exact=True).click()
        fill_num(page, '1 m³ narxi', '128')
        page.get_by_role('button', name='Yukni qabul qilish').click()
        expect(page.get_by_text('Takroriy yuk?')).to_be_visible()
        page.get_by_role('button', name='Bekor qilish').last.click()
        step(f'{tag}: takroriy yuk ushlandi')

        # 6. Arraga berish: 10 × 26
        page.goto(URL + '#/saw')
        page.get_by_role('button', name='G‘o‘lani arraga berish').click()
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
        page.get_by_role('button', name='Kiritish', exact=True).click()
        toast_has(page, 'Kiritildi')
        expect(page.get_by_text(re.compile('Yakunlangan partiyalar'))).to_be_visible()
        step(f'{tag}: tayyor mahsulot 100 dona, partiya yakunlandi')
        # ortiqcha chiqim bloklanishi
        page.get_by_role('button', name='G‘o‘lani arraga berish').click()
        page.locator('.sheet button', has_text='Dilshod').click()
        page.locator('.sheet .row', has_text='30 sm').locator('button[aria-label="Ko‘paytirish"]').click()
        page.get_by_role('button', name='Arraga berish', exact=True).click()
        toast_has(page, 'Arraga berildi')
        page.get_by_role('button', name='Tayyor kiritish').first.click()
        page.locator('.sheet select').nth(1).select_option(label='Brus 100×100×6000')
        page.locator('.sheet .stepper input').fill('20')
        expect(page.locator('.sheet .alert', has_text='oshib ketdi')).to_be_visible()
        page.locator('.sheet .stepper input').fill('5')
        page.get_by_role('button', name='Kiritish', exact=True).click()
        toast_has(page, 'Kiritildi')
        step(f'{tag}: g‘o‘ladan ko‘p mahsulot kiritish bloklandi')
        shot(page, f'{tag}-05-saw')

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
        expect(page.locator('td b', has_text='64 dona')).to_be_visible()  # 100 − 40 + 4
        page.locator('td', has_text='Taxta 25×150×6000').click()
        expect(page.locator('.fig .b', has_text='64')).to_be_visible()
        step(f'{tag}: ombor qoldig‘i 64 dona va harakat tarixi')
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
        shot(page, f'{tag}-12-seller')
        step(f'{tag}: sotuvchi roli: hisobot va yuk bo‘limi yopiq, moliya ko‘rinmaydi')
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
