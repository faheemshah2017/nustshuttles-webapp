var createError = require('http-errors');
var express = require('express');
var path = require('path');
var cookieParser = require('cookie-parser');
var logger = require('morgan');
require('dotenv').config();

var indexRouter = require('./routes/index');
var usersRouter = require('./routes/users');
var shuttlesRouter = require('./routes/shuttles');
var routesRouter = require('./routes/routes');
var analyticsRouter = require('./routes/analytics');

passport = require('passport');
session = require('express-session');
var cors = require('cors');

var firebaseAdmin = require("firebase-admin");

var flash = require('connect-flash');
MongoStore = require('connect-mongo')(session)
appRoot = path.resolve(__dirname);
SysConfig = require(appRoot + "/config/sys_config.json");

// Fetch the service account key JSON file contents
var serviceAccount = require(appRoot + "/config/nust-shuttles-firebase-adminsdk-wbztk-a11f61a0c1.json");

MongoClient = require('mongodb').MongoClient;
assert = require('assert');
ObjectId = require('mongodb').ObjectId;

var app = express();

// Passport Config
require('./config/passport')(passport);

authSecurity = function (req, res, next) {
    if (req.session.sc) {
        return next();
    } else {
        res.redirect('/login');
    }
}

// Initialize the app with a service account, granting admin privileges
console.log("Firebase service account loaded:", serviceAccount.project_id, serviceAccount.client_email);
firebaseAdmin.initializeApp({
  credential: firebaseAdmin.credential.cert(serviceAccount),
  // The database URL depends on the location of the database
  databaseURL: "https://nust-shuttles-default-rtdb.firebaseio.com"
});

// As an admin, the app has access to read and write all data, regardless of Security Rules
var db = firebaseAdmin.database();
ref = db.ref("/");
ref.child("_healthcheck").set({ lastBoot: new Date().toISOString() })
  .then(() => console.log("Firebase: startup write OK, connection is healthy"))
  .catch((e) => console.error("Firebase: startup write FAILED -", e && e.code, e && e.message));
// ref.once("value", function (snapshot) {
//   console.log(snapshot.val());
// });

authUser = function (req, res, next) {
    if (req.isAuthenticated()) {
        console.log('User logged in');
        next()
    } else {
        console.log('User not logged in');
        res.redirect('/login');
    }
}

mongodb = require('./lib/mongo_db.js')

mongodb.connectToMongo(function (db_conn) {
    col_users = db_conn.collection('users');
    col_shuttles = db_conn.collection('shuttles');
    col_routes = db_conn.collection('routes');
    col_settings = db_conn.collection('settings');
    col_alerts = db_conn.collection('alerts');
    col_logs = db_conn.collection('logs');
    col_tracking = db_conn.collection('tracking');
    col_shuttlesData = db_conn.collection('shuttlesData');
    col_shuttlesData.createIndex({ deviceId: 1, datetime: 1 }).catch((err) => {
        console.error('Failed to create shuttlesData index', err);
    });
    col_shuttlesData.createIndex({ deviceId: 1, _id: 1 }).catch((err) => {
        console.error('Failed to create shuttlesData deviceId/_id index', err);
    });
});

const user = encodeURIComponent(SysConfig.settings.liveDB.username);
const password = encodeURIComponent(SysConfig.settings.liveDB.password);
const hostname = SysConfig.settings.liveDB.hostname;
// const port = SysConfig.settings.liveDB.port;
// const authMechanism = SysConfig.settings.liveDB.authMechanism;
// const dbName = SysConfig.settings.liveDB.dbName;

// if (host == 'localhost' || host == '127.0.0.1') {
//     //DBurl = `mongodb://${host}:${port}/`;
//     if (user == '' || password == '') {
//         DBurl = `mongodb://${host}:${port}/`;
//     } else {
//         DBurl = `mongodb://${user}:${password}@${host}:${port}/${dbName}`;
//     }
// } else {
//     if (user == '' || password == '') {
//         console.log('Authentication Failed, Username and Password is required.');
//     } else {
//         DBurl = `mongodb://${user}:${password}@${host}:${port}/?authMechanism=${authMechanism}&authSource=${dbName}`;
//     }
// }

DBurl = process.env.DB_URL;

app.use(session({
  key: 'sid',
  secret: process.env.Sessions_Secret,
  resave: true,
  saveUninitialized: true,
  store: new MongoStore({
      url: DBurl,
      collection: 'sessions'
  }),
  cookie: {
      expires: 600000000
  }
}));

app.use(function (req, res, next) {
  res.locals.user = req.user || null
  next();
})

// Passport Middleware
app.use(passport.initialize());
app.use(passport.session());

app.use(cors());

app.use(flash());

// Models
user_model = require('./models/user_model');
data_model = require('./models/data_model');

// view engine setup
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

// Safe way to embed server data as JSON inside an inline <script> tag.
// Plain JSON.stringify() output can contain "</script>" (which an HTML
// parser reads as closing the tag early, truncating/corrupting the
// script - exactly this happened with a route/stop name on the Routes
// page) or U+2028/U+2029, which are valid in JSON strings but illegal
// as raw line terminators in JS source. Available in every view as
// `safeJson`.
app.locals.safeJson = function (obj) {
  var BACKSLASH = String.fromCharCode(92);
  var LINE_SEPARATOR = String.fromCharCode(8232);
  var PARAGRAPH_SEPARATOR = String.fromCharCode(8233);
  var json = JSON.stringify(obj);
  if (json === undefined) {
    // JSON.stringify(undefined) returns the value undefined, not a
    // string (e.g. a legacy user doc with no "role" field yet) - fall
    // back to a valid JSON literal instead of crashing the page.
    json = 'null';
  }
  json = json.split('<').join(BACKSLASH + 'u003c');
  json = json.split(LINE_SEPARATOR).join(BACKSLASH + 'u2028');
  json = json.split(PARAGRAPH_SEPARATOR).join(BACKSLASH + 'u2029');
  return json;
};

app.use(logger('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

app.use('/', indexRouter);
app.use('/users', usersRouter);
app.use('/shuttles', shuttlesRouter);
app.use('/routes', routesRouter);
app.use('/analytics', analyticsRouter);

// error handler
app.use(function(err, req, res, next) {
  // set locals, only providing error in development
  res.locals.message = err.message;
  res.locals.error = req.app.get('env') === 'development' ? err : {};

  // render the error page
  res.status(err.status || 500);
  res.render('error');
});

// catch 404 and forward to error handler
app.use(function(req, res, next) {
  next(createError(404));
});

module.exports = app;


// https://nustshuttles.000webhostapp.com/nust_shuttles.php
// https://shuttles.herokuapp.com/shuttles/sendLocation
