// Connection to your Supabase project. See README.md for the setup steps.
// Leave SUPABASE_URL empty to run in demo mode, where everything stays in the visitor's own browser.
//
// SUPABASE_ANON_KEY is meant to be public. It is safe in this file because the database rules in
// supabase/setup.sql decide what anyone can read or change. Never put the "service_role" key here.
window.RE_CONFIG = {
  SUPABASE_URL: "https://xgypyksznfiqwoovlgfw.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhneXB5a3N6bmZpcXdvb3ZsZ2Z3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA3NzE5ODksImV4cCI6MjEwNjM0Nzk4OX0.lGgRUy5onXPJlST0ShSkDB6sphPUSzpbif6xUYEKh6I",
  VOTE_URL: "https://rootapp.gg/roty",   // where the Root Awards vote banner on the home page sends people. Empty: the Root support server.
  EMAIL_DOMAIN: "rootemojis.com", // usernames are turned into name@this-domain for the login system
};
