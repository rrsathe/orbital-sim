mod inspire;
mod orbital_sync;

use laravel::schedule::{self, Schedule};

#[schedule::tasks]
fn schedule(schedule: &mut Schedule) {
    schedule.command("inspire").hourly();
    schedule.command("orbital:sync").every_two_hours();
}
