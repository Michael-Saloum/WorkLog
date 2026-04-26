using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace WorkLog.Controllers
{
    [Authorize]
    public class EntriesController : Controller
    {
        [HttpPost]
        public IActionResult Delete() => Ok();
    }
}