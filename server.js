const express = require('express');
const session = require('express-session');
const flash = require('connect-flash');
const path = require('path');

const authRoutes = require('./routes/auth');
const residentRoutes = require('./routes/resident');
const adminRoutes = require('./routes/admin');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

app.use(
  session({
    secret: process.env.SESSION_SECRET || 'readyph-dev-secret-change-me',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 1000 * 60 * 60 * 8 },
  })
);
app.use(flash());

// Make flash messages available to every view without repeating it per-route
app.use((req, res, next) => {
  res.locals.messages = { error: req.flash('error'), success: req.flash('success') };
  next();
});

app.get('/', (req, res) => {
  if (!req.session.user) return res.redirect('/login');
  res.redirect(req.session.user.role === 'resident' ? '/resident' : '/admin');
});

app.use('/', authRoutes);
app.use('/resident', residentRoutes);
app.use('/admin', adminRoutes);

app.use((req, res) => {
  res.status(404).send('Page not found. <a href="/">Go home</a>');
});

app.listen(PORT, () => {
  console.log(`ReadyPH running at http://localhost:${PORT}`);
});
