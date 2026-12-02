"""Shared helpers: state names, state codes, constituency name cleaning."""
import re
import unicodedata

# ECI state codes (as used on results.eci.gov.in) for today's states and UTs,
# plus codes for units that no longer exist (H.. = historic, our own).
STATE_CODES = {
    'Andhra Pradesh': 'S01', 'Arunachal Pradesh': 'S02', 'Assam': 'S03', 'Bihar': 'S04', 'Goa': 'S05',
    'Gujarat': 'S06', 'Haryana': 'S07', 'Himachal Pradesh': 'S08', 'Karnataka': 'S10', 'Kerala': 'S11',
    'Madhya Pradesh': 'S12', 'Maharashtra': 'S13', 'Manipur': 'S14', 'Meghalaya': 'S15', 'Mizoram': 'S16',
    'Nagaland': 'S17', 'Odisha': 'S18', 'Punjab': 'S19', 'Rajasthan': 'S20', 'Sikkim': 'S21',
    'Tamil Nadu': 'S22', 'Tripura': 'S23', 'Uttar Pradesh': 'S24', 'West Bengal': 'S25',
    'Chhattisgarh': 'S26', 'Jharkhand': 'S27', 'Uttarakhand': 'S28', 'Telangana': 'S29',
    'Andaman & Nicobar Islands': 'U01', 'Chandigarh': 'U02',
    'Dadra & Nagar Haveli and Daman & Diu': 'U03', 'Delhi': 'U05', 'Lakshadweep': 'U06',
    'Puducherry': 'U07', 'Jammu & Kashmir': 'U08', 'Ladakh': 'U09',
    # Units that existed for some elections only
    'Dadra & Nagar Haveli': 'H01', 'Daman & Diu': 'H02', 'Goa, Daman & Diu': 'H03',
    'Ajmer': 'H04', 'Bhopal': 'H05', 'Bilaspur': 'H06', 'Bombay': 'H07', 'Coorg': 'H08',
    'Hyderabad': 'H09', 'Kutch': 'H10', 'Madhya Bharat': 'H11', 'Madras': 'H12', 'Mysore': 'H13',
    'PEPSU': 'H14', 'Saurashtra': 'H15', 'Travancore-Cochin': 'H16', 'Vindhya Pradesh': 'H17',
}

GEO_STATE = {
    'ORISSA': 'Odisha', 'UTTARANCHAL': 'Uttarakhand', 'PONDICHERRY': 'Puducherry',
    'NATIONAL CAPITAL TERRITORY OF DELHI': 'Delhi', 'ANDAMAN & NICOBAR': 'Andaman & Nicobar Islands',
    'ANDAMAN & NICOBAR ISLANDS': 'Andaman & Nicobar Islands',
    'DADRA AND NAGAR HAVELI AND DAMAN AND DIU': 'Dadra & Nagar Haveli and Daman & Diu',
    'JAMMU AND KASHMIR': 'Jammu & Kashmir',
}


def canonical_geo_state(raw):
    s = ' '.join(raw.split()).upper()
    if s in GEO_STATE:
        return GEO_STATE[s]
    t = s.title().replace(' And ', ' & ')
    return t


FULL_NAME_ALIASES = {
    'A AND N ISLANDS': 'Andaman & Nicobar Islands', 'D AND N HAVELI': 'Dadra & Nagar Haveli',
    'L M AND A ISLANDS': 'Lakshadweep', 'LACCADIVE MINICOY AND AMINDIVI': 'Lakshadweep',
    'AUTONOMOUS DISTS': 'Autonomous District', 'DELHI CITY': 'Chandni Chowk', 'TELLI CHERRY': 'Tellicherry',
}


def clean_pc_name(raw):
    """'Kaziranga (ex Kaliabor)' -> 'Kaziranga'; 'KARIMGANJ (SC)' -> 'Karimganj'."""
    s = re.sub(r'\((ex [^)]*|sc|st|gen)\)', '', raw.strip(), flags=re.I)
    s = ' '.join(s.split()).strip(' -')
    s = FULL_NAME_ALIASES.get(s.upper(), s)
    return s if not s.isupper() and not s.islower() else s.title()


def name_key(raw):
    """Aggressive key for fuzzy matching of constituency names."""
    s = unicodedata.normalize('NFKD', raw).encode('ascii', 'ignore').decode().upper()
    s = re.sub(r'\((EX [^)]*|SC|ST|GEN|S\.C\.|S\.T\.)\)', ' ', s)
    s = re.sub(r'[^A-Z ]', ' ', s)
    # Common spelling variants
    for a, b in [('PUR ', 'PUR '), ('AA', 'A'), ('EE', 'I'), ('OO', 'U'), ('W', 'V'), ('TH', 'T'),
                 ('DH', 'D'), ('BH', 'B'), ('KH', 'K'), ('GH', 'G'), ('SH', 'S'), ('Y', 'I'), ('Z', 'J'),
                 ('PH', 'F')]:
        s = s.replace(a, b)
    s = ' '.join(s.split())
    return ' '.join(ALIASES.get(w, w) for w in s.split()) if 'ALIASES' in globals() else s


# Old or variant spellings -> the spelling used in the boundary files / Census 2011 districts.
# Applied word by word to name_key() output.
_ALIASES_RAW = {
    'Bhongir': 'Bhuvanagiri', 'Aruku': 'Araku', 'Monger': 'Monghyr', 'Munger': 'Monghyr', 'Badaun': 'Budaun',
    'Poona': 'Pune', 'Thana': 'Thane', 'Masulipatnam': 'Machilipatnam', 'Chittor': 'Chittoor', 'Panjim': 'Panaji',
    'Marmagoa': 'Mormugao', 'Marmagao': 'Mormugao', 'Sibsagar': 'Sivasagar', 'Chailbassa': 'Singhbhum',
    'Chaibasa': 'Singhbhum', 'Manbhum': 'Dhanbad', 'Shahabad': 'Arrah', 'Champaran': 'Bettiah', 'Kessaria': 'Motihari',
    'Pupari': 'Sitamarhi', 'Madhipura': 'Madhepura', 'Cuddapah': 'Kadapa', 'Trichur': 'Thrissur', 'Calicut': 'Kozhikode',
    'Cannanore': 'Kannur', 'Quilon': 'Kollam', 'Trivandrum': 'Thiruvananthapuram', 'Alleppey': 'Alappuzha',
    'Baroda': 'Vadodara', 'Broach': 'Bharuch', 'Simla': 'Shimla', 'Jullundur': 'Jalandhar', 'Ferozepur': 'Firozpur',
    'Hissar': 'Hisar', 'Gauhati': 'Guwahati', 'Benares': 'Varanasi', 'Banaras': 'Varanasi', 'Cawnpore': 'Kanpur',
    'Hardwar': 'Haridwar', 'Tellicherry': 'Kannur', 'Bellary': 'Ballari', 'Bijapur': 'Vijayapura',
    'Belgaum': 'Belagavi', 'Gulbarga': 'Kalaburagi', 'Mangalore': 'Dakshina Kannada', 'Tanjore': 'Thanjavur',
    'Trichy': 'Tiruchirappalli', 'Tiruchirapalli': 'Tiruchirappalli', 'Chingleput': 'Chengalpattu',
    'Pondicherry': 'Puducherry', 'Mahasu': 'Shimla', 'Dabhoi': 'Vadodara', 'Gudivada': 'Krishna', 'Kavali': 'Nellore',
    'Vicarabad': 'Chevella', 'Baloda': 'Raipur', 'Golugonda': 'Visakhapatnam', 'Markapur': 'Prakasam', 'Adoni': 'Kurnool',
    'Padapalli': 'Peddapalle', 'Peddapalli': 'Peddapalle', 'Cheepurupalli': 'Vizianagaram',
    'Narsipatnam': 'Anakapalli', 'Bombay': 'Mumbai', 'Coorg': 'Kodagu', 'Gulabarga': 'Gulbarga', 'Udipi': 'Udupi',
    'Kasergod': 'Kasaragod', 'Poonani': 'Ponnani', 'Ambalapuzha': 'Alappuzha', 'Peermade': 'Idukki',
    'Hoskote': 'Bangalore Rural', 'Madhugiri': 'Tumkur', 'Nadhugiri': 'Tumkur', 'Zalawad': 'Surendranagar',
    'Halar': 'Jamnagar', 'Sorath': 'Junagadh', 'Girnar': 'Junagadh', 'Gohilwad': 'Bhavnagar', 'Miraj': 'Sangli',
    'Bhusawal': 'Jalgaon', 'Khandesh': 'Dhule', 'Kesaria': 'Motihari', 'Pupri': 'Sitamarhi', 'Jaynagar': 'Madhubani',
    'Mahua': 'Vaishali', 'Sonbarsa': 'Saharsa', 'Sabarmati': 'Ahmedabad', 'Ibrahimpatam': 'Chevella',
    'Kustagi': 'Koppal', 'Dhulia': 'Dhule', 'Chanda': 'Chandrapur', 'Yeotmal': 'Yavatmal', 'Bhir': 'Beed',
    'Chitaldrug': 'Chitradurga', 'Mandasur': 'Mandsaur', 'Nimar': 'Khandwa', 'Qullon': 'Kollam',
    'Trivanduram': 'Thiruvananthapuram', 'Nandeo': 'Nanded', 'Rupar': 'Ropar', 'Wandiwash': 'Tiruvannamalai',
    'Tiruttani': 'Tiruvallur', 'Fazilka': 'Firozpur', 'Chatrapur': 'Ganjam', 'Bhanjanagar': 'Ganjam',
    'Hindaun': 'Karauli', 'Khamgaon': 'Buldhana', 'Tiptur': 'Tumkur', 'Thiruvalla': 'Pathanamthitta',
    'Mavilekara': 'Mavelikara', 'Dhenkanai': 'Dhenkanal', 'Vikarabad': 'Chevella', 'Ambad': 'Jalna', 'Laccadive': 'Lakshadweep', 'Cith': 'City', 'Gadwal': 'Mahbubnagar', 'Jainagar': 'Madhubani', 'Bodda': 'Godda',
}

ALIASES = {}
ALIASES = {name_key(k): name_key(v) for k, v in _ALIASES_RAW.items()}
