using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace WorkLog.Controllers
{
    [Authorize]
    public class LlmNativeController : Controller
    {
        public IActionResult Index() => View();
    }
}