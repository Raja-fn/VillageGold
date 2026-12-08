class HttpError extends Error {
    constructor(status, message, details) {
        super(message);
        this.status = status;
        this.details = details;
    }
}

const INDIAN_STATES = [
    'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
    'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
    'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
    'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
    'Uttar Pradesh', 'Uttarakhand', 'West Bengal'
];

const clean = (v, max = 200) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

/** Accepts 10-digit Indian mobiles with optional +91 / 0 prefix; returns the 10 digits or null. */
function normalisePhone(v) {
    const digits = String(v ?? '').replace(/\D/g, '');
    const ten = digits.length === 12 && digits.startsWith('91') ? digits.slice(2)
        : digits.length === 11 && digits.startsWith('0') ? digits.slice(1)
            : digits;
    return /^[6-9]\d{9}$/.test(ten) ? ten : null;
}

function isEmail(v) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) && v.length <= 160;
}

function validateCustomer(body) {
    const errors = {};
    const c = {
        name: clean(body?.name, 80),
        phone: normalisePhone(body?.phone),
        email: clean(body?.email, 160).toLowerCase(),
        address: clean(body?.address, 300),
        city: clean(body?.city, 60),
        state: clean(body?.state, 60),
        pincode: clean(body?.pincode, 6),
        notes: clean(body?.notes, 300)
    };
    if (c.name.length < 2) errors.name = 'Please enter your full name.';
    if (!c.phone) errors.phone = 'Please enter a valid 10-digit mobile number.';
    if (c.email && !isEmail(c.email)) errors.email = 'Please enter a valid email address.';
    if (c.address.length < 8) errors.address = 'Please enter your full address (house no., street, area).';
    if (c.city.length < 2) errors.city = 'Please enter your city.';
    if (!INDIAN_STATES.includes(c.state)) errors.state = 'Please choose your state.';
    if (!/^[1-9]\d{5}$/.test(c.pincode)) errors.pincode = 'Please enter a valid 6-digit pincode.';

    if (Object.keys(errors).length) throw new HttpError(422, 'Please check the highlighted fields.', errors);
    if (!c.email) c.email = null;
    if (!c.notes) c.notes = null;
    return c;
}

module.exports = { HttpError, INDIAN_STATES, clean, normalisePhone, isEmail, validateCustomer };
